// The places of the story, now with their insides: your hideout under the
// roofs (bed, safe, weapons, the case board on the Sucrerouge), Tatie Rose's
// pâtisserie with its tea room and praline kitchen, and the Arsenal du Rhône
// with its shooting range. Each has one door, next to its marker in the city.
// Layout in local metres: x across, z from the door inwards.

import * as THREE from 'three';
import { tileTexture } from '../world/brands.js';
import { rand, formatMoney } from '../util.js';
import { canvasTex, windowView, painting } from './homeDefs.js';
import { chair, shelf, propGroup, hangGarment, revealPralines, laptop, coffeeCup, mannequin, OUTFITS } from './interiorDefs.js';
import { inst, hplane, glowMat, repeatTex, glass, menu, pastryGeos, pastryTray } from './quartierDefs.js';
import { flatFront, sleepAt, onSeat, cat, walkCat } from './appartDefs.js';
import { MISSIONS } from './missions.js';
import { WEAPONS, GUNS } from './weapons.js';

const PRALINES = 20; // as in pickups.js

// ---- Textures -------------------------------------------------------------------
function wrapped(t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }

function concreteTexture() {
  return wrapped(canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#8e9091'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 2600; k++) { const v = 112 + Math.floor(rand() * 48); c.fillStyle = `rgba(${v},${v},${v + 3},0.35)`; c.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2); }
    c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 3;
    for (let k = 0; k < 26; k++) { c.beginPath(); c.arc(rand() * w, rand() * h, 12 + rand() * 40, rand() * 6, rand() * 6 + 1.4); c.stroke(); }
    c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(0, 0, w, 2); c.fillRect(0, 0, 2, h);
  }));
}

function brickTexture() {
  return wrapped(canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#cfc4b6'; c.fillRect(0, 0, w, h);
    const bh = 16, bw = 52;
    for (let row = 0; row * bh < h; row++) {
      for (let x = (row % 2) * -26; x < w; x += bw) {
        const r = 130 + rand() * 45, gg = 58 + rand() * 26, b = 44 + rand() * 18;
        c.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`; c.fillRect(x + 2, row * bh + 2, bw - 4, bh - 3);
        c.fillStyle = 'rgba(0,0,0,0.14)'; c.fillRect(x + 2, row * bh + bh - 4, bw - 4, 2);
        c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(x + 2, row * bh + 2, bw - 4, 2);
      }
    }
  }));
}

function stripes(a, b, n = 16) {
  return wrapped(canvasTex(256, 64, (c, w, h) => {
    for (let k = 0; k < n; k++) { c.fillStyle = k % 2 ? a : b; c.fillRect((k * w) / n, 0, w / n + 1, h); }
    c.fillStyle = 'rgba(255,255,255,0.25)'; for (let k = 0; k < n; k += 2) c.fillRect((k * w) / n + 2, 0, 1, h);
  }));
}

// The case board: photos, notes and red string on cork.
function boardTexture() {
  return canvasTex(512, 320, (c, w, h) => {
    c.fillStyle = '#b98a5a'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 2200; k++) { c.fillStyle = rand() < 0.5 ? 'rgba(90,50,20,0.35)' : 'rgba(240,200,150,0.25)'; c.fillRect(rand() * w, rand() * h, 2, 2); }
    c.strokeStyle = '#5d3a1a'; c.lineWidth = 10; c.strokeRect(5, 5, w - 10, h - 10);
    // A scrap of city map.
    c.fillStyle = '#efe7d4'; c.fillRect(190, 110, 150, 110);
    c.strokeStyle = '#7fb2d8'; c.lineWidth = 8; c.beginPath(); c.moveTo(210, 110); c.bezierCurveTo(200, 160, 230, 190, 240, 220); c.stroke();
    c.beginPath(); c.moveTo(320, 110); c.bezierCurveTo(300, 160, 290, 190, 280, 220); c.stroke();
    c.fillStyle = '#c75b4a'; c.fillRect(250, 160, 18, 12);
    const pin = (x, y) => { c.fillStyle = '#d32f2f'; c.beginPath(); c.arc(x, y, 5, 0, Math.PI * 2); c.fill(); };
    // Polaroids of the Sucrerouge family.
    const faces = [[40, 30, '#f1c9a5', '#8a6a3c', 'MME SUCREROUGE'], [380, 28, '#e0ac87', '#222', 'LE FILS'], [40, 190, '#f3d2bf', '#d9d9d9', 'LE CHIMISTE ?'], [390, 190, '#d7a07a', '#5d3a1a', 'LE CHAUFFEUR']];
    const pts = [];
    for (const [x, y, skin, hair, name] of faces) {
      c.save(); c.translate(x + 45, y + 55); c.rotate(rand.range(-0.12, 0.12));
      c.fillStyle = '#fafafa'; c.fillRect(-45, -55, 90, 110);
      c.fillStyle = '#ad1457'; c.fillRect(-38, -48, 76, 72);
      c.fillStyle = skin; c.beginPath(); c.arc(0, -10, 20, 0, Math.PI * 2); c.fill();
      c.fillStyle = hair; c.beginPath(); c.arc(0, -18, 21, Math.PI, 0); c.fill();
      c.fillStyle = '#222'; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText(name, 0, 44);
      c.restore();
      pts.push([x + 45, y + 6]);
      pin(x + 45, y + 6);
    }
    // Notes.
    const note = (x, y, color, lines) => {
      c.save(); c.translate(x, y); c.rotate(rand.range(-0.08, 0.08));
      c.fillStyle = color; c.fillRect(0, 0, 112, 70);
      c.fillStyle = '#1a237e'; c.font = '13px "Comic Sans MS", cursive';
      lines.forEach((l, i) => c.fillText(l, 8, 20 + i * 17));
      c.restore();
      pin(x + 56, y + 4);
      pts.push([x + 56, y + 4]);
    };
    note(160, 12, '#fff59d', ['Entrepôt du quai', '= stock volé ?', 'Livraisons 6 h']);
    note(200, 232, '#f8bbd0', ['Recette page 2 :', 'coffre du bureau', 'Sucrerouge !!']);
    note(360, 130, '#c5e1a5', ['Pralines cachées', '20 en tout', 'cherche partout']);
    // Red string between the pins.
    c.strokeStyle = '#c62828'; c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < pts.length; i++) { const [x, y] = pts[i], [x2, y2] = pts[(i + 3) % pts.length]; c.moveTo(x, y); c.lineTo(x2, y2); }
    c.moveTo(pts[0][0], pts[0][1]); c.lineTo(259, 166);
    c.stroke();
    c.fillStyle = '#222'; c.font = 'bold 20px Georgia, serif'; c.textAlign = 'center';
    c.fillText('OPÉRATION PRALINE', w / 2, 102);
  });
}

function neonTexture(text, color) {
  return canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    c.font = 'italic bold 84px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.shadowColor = color; c.shadowBlur = 26; c.fillStyle = color;
    c.fillText(text, w / 2, h / 2 + 4);
    c.shadowBlur = 0; c.fillStyle = '#fff3fa'; c.fillText(text, w / 2, h / 2 + 4);
  });
}

// ---- Lyon TV and the console ------------------------------------------------------
function headline(g) {
  const n = g.save.pralines.length, w = g.police.wanted, s = g.stats;
  if (w >= 3) return `ALERTE : un individu en chemise bleue sème la police dans la Presqu’île (${w} étoiles).`;
  if (w > 0) return 'Course-poursuite signalée près de Bellecour : la police recherche un trentenaire en chemise bleue.';
  if (g.missions.index >= MISSIONS.length) return 'Madame Sucrerouge arrêtée ! Les pralines roses sont de retour à Lyon, la Maison Sucrerouge ferme ses portes.';
  if (g.missions.index >= 8) return 'Scandale : le commissaire Gnafron fait arrêter des policiers corrompus. Le nom de Madame Sucrerouge circule.';
  if (g.missions.index >= 5) return 'Guerre des pralines : des camionnettes roses bradent des pralines au colorant dans toute la ville.';
  if (n >= 10) return `Mystère : ${n} pralines roses retrouvées dans les rues de Lyon. Qui est le collectionneur ?`;
  if ((s.cars || 0) > 5) return `Vague de vols de voitures sur la Presqu’île : ${s.cars} véhicules disparus cette semaine.`;
  return 'Pénurie de pralines roses : les pâtissiers lyonnais accusent la Maison Sucrerouge.';
}

function drawNews(c, w, h, g, t) {
  const gr = c.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#0d2a5c'); gr.addColorStop(1, '#061533');
  c.fillStyle = gr; c.fillRect(0, 0, w, h);
  // The anchor.
  c.fillStyle = '#16346e'; c.fillRect(250, 40, 220, 170);
  c.fillStyle = '#f1c9a5'; c.beginPath(); c.arc(360, 100, 30, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#4e342e'; c.beginPath(); c.arc(360, 88, 31, Math.PI, 0); c.fill();
  c.fillStyle = '#263238'; c.fillRect(318, 132, 84, 78);
  c.fillStyle = '#fff'; c.fillRect(354, 132, 12, 40);
  c.fillStyle = '#d6001c'; c.fillRect(20, 24, 120, 34);
  c.fillStyle = '#fff'; c.font = 'bold 22px Helvetica, Arial, sans-serif'; c.fillText('LYON TV', 32, 49);
  c.fillStyle = 'rgba(255,255,255,0.8)'; c.font = '16px Helvetica, Arial, sans-serif'; c.fillText(g.sky.label(), 160, 47);
  // Lower third and the ticker.
  c.fillStyle = '#d6001c'; c.fillRect(0, 196, 150, 34);
  c.fillStyle = '#fff'; c.font = 'bold 18px Helvetica, Arial, sans-serif'; c.fillText('FLASH INFO', 14, 219);
  c.fillStyle = '#ffffff'; c.fillRect(150, 196, w - 150, 34);
  c.fillStyle = '#111'; c.font = 'bold 15px Helvetica, Arial, sans-serif';
  const hl = headline(g);
  c.fillText(hl.length > 54 ? hl.slice(0, 52) + '…' : hl, 160, 218);
  c.fillStyle = '#0a1a3a'; c.fillRect(0, 230, w, h - 230);
  c.fillStyle = '#ffd54f'; c.font = '15px Helvetica, Arial, sans-serif';
  const tick = `Météo : ${g.weather.label()} sur Lyon · Bourse : la praline rose s’envole · OL : victoire 3-1 · Fête des Lumières : les lumignons sont prêts · ${hl} · `;
  const tw = c.measureText(tick).width;
  const x = -((t * 60) % tw);
  c.fillText(tick + tick, x, 254);
}

function drawKart(c, w, h, t) {
  c.fillStyle = '#7ec8f0'; c.fillRect(0, 0, w, h * 0.45);
  c.fillStyle = '#4caf50'; c.fillRect(0, h * 0.45, w, h);
  // The road in perspective.
  const cx = w / 2 + Math.sin(t * 0.9) * 60;
  for (let i = 0; i < 24; i++) {
    const y0 = h * 0.45 + (i * h * 0.55) / 24, k = (i + 1) / 24;
    c.fillStyle = (Math.floor(i - t * 8) % 2 === 0) ? '#555' : '#5f5f5f';
    const half = 30 + k * 220;
    c.fillRect(cx - half + (1 - k) * Math.sin(t) * 40, y0, half * 2, h * 0.55 / 24 + 1);
    c.fillStyle = (Math.floor(i - t * 8) % 2 === 0) ? '#e53935' : '#fff';
    c.fillRect(cx - half - 10 + (1 - k) * Math.sin(t) * 40, y0, 10, h * 0.55 / 24 + 1);
    c.fillRect(cx + half + (1 - k) * Math.sin(t) * 40, y0, 10, h * 0.55 / 24 + 1);
  }
  // Fourvière on the horizon, the pink kart, a rival.
  c.fillStyle = '#e8e2d0'; c.fillRect(60, h * 0.3, 40, h * 0.15); c.fillRect(72, h * 0.22, 16, h * 0.08);
  c.fillStyle = '#2196f3'; c.fillRect(w / 2 + Math.sin(t * 1.7) * 70 - 14, h * 0.58, 28, 16);
  c.fillStyle = '#e0559a'; c.fillRect(w / 2 - 30, h * 0.78, 60, 30);
  c.fillStyle = '#111'; c.fillRect(w / 2 - 36, h * 0.86, 14, 12); c.fillRect(w / 2 + 22, h * 0.86, 14, 12);
  c.fillStyle = '#fff'; c.font = 'bold 22px Helvetica, Arial, sans-serif'; c.fillText('PRALINE KART', 16, 30);
  c.fillText(`TOUR ${1 + (Math.floor(t / 6) % 3)}/3`, w - 140, 30);
}

// ---- Small 3D pieces ----------------------------------------------------------------
function gunShape(kind, metal, grip) {
  const g = new THREE.Group();
  const add = (sx, sy, sz, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
  if (kind === 'pistol') {
    add(0.21, 0.035, 0.03, 0, 0.03, 0, metal);
    add(0.04, 0.1, 0.028, -0.07, -0.03, 0, grip).rotation.z = -0.25;
  } else if (kind === 'smg') {
    add(0.34, 0.06, 0.04, 0, 0.02, 0, metal);
    add(0.12, 0.02, 0.02, 0.22, 0.03, 0, metal);
    add(0.035, 0.16, 0.03, 0.03, -0.09, 0, grip);
    add(0.04, 0.09, 0.028, -0.1, -0.05, 0, grip).rotation.z = -0.3;
    add(0.16, 0.04, 0.03, -0.24, 0.0, 0, grip);
  } else {
    add(0.62, 0.035, 0.035, 0.18, 0.04, 0, metal);
    add(0.4, 0.03, 0.03, 0.12, 0.0, 0, metal);
    add(0.18, 0.045, 0.045, 0.16, -0.01, 0, grip);
    add(0.34, 0.07, 0.04, -0.3, -0.02, 0, grip).rotation.z = 0.12;
  }
  return g;
}

function edison(B, x, z, drop) {
  const H = B.H;
  B.box(x - 0.005, z - 0.005, x + 0.005, z + 0.005, H - drop, H, B.mat(0x111111), null, false);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb347, emissiveIntensity: 1.6 }));
  bulb.scale.y = 1.3;
  bulb.position.set(x, H - drop - 0.06, z);
  B.group.add(bulb);
  return bulb;
}

// ---- Planque: actions ---------------------------------------------------------------
function caseBoard(s) {
  const g = s.game, m = g.missions, n = g.save.pralines.length;
  const next = MISSIONS[m.index];
  g.hud.toast(`${next ? `Prochaine étape : « ${next.title} » (mission ${m.index + 1} / ${MISSIONS.length}), Tatie Rose attend à la pâtisserie.` : 'L’affaire Sucrerouge est bouclée : Lyon a retrouvé ses pralines.'} Pralines retrouvées : ${n} / ${PRALINES}.`);
  if (n < PRALINES && (!s.flags.boardAt || g.time - s.flags.boardAt > 300)) {
    s.flags.boardAt = g.time;
    revealPralines(s, 1, 'Une punaise rouge sur le plan');
  }
}

function safeMenu(s) {
  const g = s.game;
  const move = (n) => {
    if (n > 0 && g.money < n) { g.hud.toast('Vous n’avez pas autant sur vous.'); g.audio.fail(); return false; }
    if (n < 0 && g.stash < -n) return false;
    g.money -= n; g.stash += n;
    g.audio.cash();
    g.hud.closeShop();
    g.persist();
    g.hud.toast(`Coffre : ${formatMoney(g.stash)} à l’abri, ${formatMoney(g.money)} en poche.`);
    return true;
  };
  const items = [];
  for (const a of [100, 500, 2000]) if (g.money >= a) items.push({ label: `Déposer ${formatMoney(a)}`, price: 0, action: () => move(a) });
  if (g.money > 0) items.push({ label: `Tout déposer (${formatMoney(g.money)})`, price: 0, action: () => move(Math.floor(g.money)) });
  if (g.stash > 0) items.push({ label: `Tout retirer (${formatMoney(g.stash)})`, price: 0, action: () => move(-g.stash) });
  if (g.stash >= 500) items.push({ label: 'Retirer 500 €', price: 0, action: () => move(-500) });
  g.hud.shop('Coffre-fort', `À l’abri : ${formatMoney(g.stash)}. L’argent du coffre ne se perd pas à l’hôpital ni au commissariat.`, items);
}

function wardrobeMenu(s) {
  const g = s.game, pl = g.player, owned = g.save.outfits || [];
  const list = OUTFITS.filter((o) => o.price === 0 || owned.includes(o.id));
  g.hud.shop('Penderie', list.length > 1 ? 'Les tenues achetées en boutique vous attendent ici.' : 'La penderie est presque vide : les tenues achetées chez H&M arriveront ici.', list.map((o) => ({
    label: o.label.replace(' (gratuit)', ''), price: 0,
    action: () => {
      g.hud.closeShop();
      s.doAction('Vous vous changez…', 2, () => {
        pl.setOutfit(o.outfit);
        if (g.police.wanted > 0 && o.id !== 'nicolito') { g.police.setWanted(g.police.wanted - 1); g.hud.toast('Nouveau look : la police perd votre signalement (−1 étoile).'); }
        else g.hud.toast('Changement de look.');
      });
      return true;
    },
  })));
}

function ammoCrate(s) {
  const g = s.game, pl = g.player;
  if (s.flags.ammoAt && g.time - s.flags.ammoAt < 240) { g.hud.toast('La caisse de munitions est vide. Votre fournisseur repasse dans quelques minutes.'); return; }
  const guns = GUNS.filter((id) => pl.hasWeapon(id));
  if (!guns.length) { g.hud.toast('Le râtelier est vide : achetez une arme à l’Arsenal du Rhône, la caisse de munitions fera le reste.'); return; }
  s.doAction('Vous remplissez vos chargeurs…', 2.5, () => {
    s.flags.ammoAt = g.time;
    for (const id of guns) pl.ammo[id].reserve += WEAPONS[id].clip * 2;
    g.hud.toast(`Munitions : deux chargeurs de plus pour ${guns.map((id) => WEAPONS[id].name).join(', ')}.`);
  }, { anim: 'work', heading: Math.PI / 2, sound: () => s.game.audio.click() });
}

function spareVest(s) {
  const g = s.game, pl = g.player;
  if (s.flags.vestAt && g.time - s.flags.vestAt < 600) { g.hud.toast('Le gilet de rechange est parti au pressing (encore quelques minutes).'); return; }
  if (pl.armor >= 100) { g.hud.toast('Vous portez déjà un gilet en parfait état.'); return; }
  s.doAction('Vous enfilez le gilet pare-balles…', 2.2, () => { s.flags.vestAt = g.time; pl.armor = 100; g.hud.toast('Gilet pare-balles enfilé (blindage plein).'); }, { anim: 'work', heading: Math.PI / 2 });
}

function telescope(s) {
  const g = s.game;
  s.doAction('Vous scrutez les toits de Lyon…', 3, () => {
    if (!s.flags.scopeAt || g.time - s.flags.scopeAt > 180) { s.flags.scopeAt = g.time; revealPralines(s, 1, 'Le télescope'); }
    else g.hud.toast(rand.pick([
      'Une dame fait son yoga sur un balcon de la rue Mercière.',
      'La basilique de Fourvière brille au soleil. Un cycliste pousse son vélo dans la montée.',
      'Une voiture de police tourne en rond place des Jacobins.',
      'Un camion rose Sucrerouge se gare devant l’entrepôt du quai. Tiens, tiens.',
    ]));
  }, { anim: 'look', heading: Math.PI / 2 });
}

function punchBag(s, B) {
  const g = s.game;
  s.doAction('Enchaînement de crochets sur le sac…', 4, () => {
    g.stats.fitness = Math.min(100, (g.stats.fitness || 0) + 1.5);
    g.player.stamina = 1;
    g.hud.toast(`Bonne séance ! Forme : ${Math.round(g.stats.fitness)} %.`);
  }, { anim: 'box', heading: 0, tick: () => { if (rand() < 0.08) { g.audio.punch(); B.bagAmp = Math.min(0.4, B.bagAmp + 0.12); } } });
}

function tvMenu(s, B) {
  const g = s.game;
  g.hud.shop('Télé et console', 'Le canapé vous tend les bras.', [
    { label: B.tvOn ? 'Éteindre la télé' : 'Allumer Lyon TV (le flash info)', price: 0, action: () => {
      g.hud.closeShop();
      B.tvOn = !B.tvOn; B.tvMode = 'news';
      if (B.tvOn) g.hud.toast(`Lyon TV : « ${headline(g)} »`);
      return true;
    } },
    { label: 'Jouer à « Praline Kart » sur la console', price: 0, action: () => { g.hud.closeShop(); kart(s, B); return true; } },
  ]);
}

function kart(s, B) {
  const g = s.game;
  const back = onSeat(s, -2.85, 7.5, -Math.PI / 2);
  const was = B.tvOn;
  B.tvOn = true; B.tvMode = 'kart';
  let good = 0;
  const steps = [['Départ : appuyez au feu vert', 1.0, [0.6, 0.72]], ['Le virage de Fourvière : freinez juste', 1.15, [0.42, 0.54]], ['Dernière ligne droite : le turbo !', 1.3, [0.7, 0.8]]];
  const step = (i) => s.doMeter(steps[i][0], steps[i][1], steps[i][2], (res) => {
    if (res === 'parfait') { good++; g.audio.beep(); } else g.audio.click();
    if (i < 2) { step(i + 1); return; }
    back();
    B.tvMode = 'news'; B.tvOn = was;
    g.hud.toast(good === 3 ? 'Première place à Praline Kart ! Vous criez tout seul dans le salon.' : good ? `${['', 'Quatrième', 'Deuxième'][good]} place. La revanche, plus tard.` : 'Dernier, avec une banane sur le capot. Vous rangez la manette.');
    s.heal(5);
  }, { anim: 'sit', heading: -Math.PI / 2 });
  step(0);
}

// ---- La planque ---------------------------------------------------------------------
function planque() {
  return {
    id: 'planque', brand: 'planque', size: [14, 14], height: 3.4, noKit: true, home: true,
    street: { poi: 'planque', facade: 'door' },
    welcome: 'Votre planque sous les toits : le lit, le coffre, les armes et le tableau d’enquête sur les Sucrerouge.',
    onEnter(s) {
      const B = s.current.B, n = s.game.save.pralines.length;
      const c = B.plaqueCanvas.getContext('2d');
      c.fillStyle = '#1b1b1b'; c.fillRect(0, 0, 512, 64);
      c.fillStyle = '#e8c76a'; c.font = 'bold 30px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(`MA COLLECTION · ${n} / ${PRALINES} PRALINES`, 256, 34);
      B.plaqueTex.needsUpdate = true;
    },
    update(s, dt) {
      const B = s.current.B, g = s.game, pl = g.player;
      B.bagT += dt;
      B.bagAmp *= Math.exp(-dt * 0.7);
      B.bag.rotation.x = Math.sin(B.bagT * 3.1) * B.bagAmp;
      B.bag.rotation.z = Math.sin(B.bagT * 2.3) * B.bagAmp * 0.4;
      B.fishT += dt * (B.fed > 0 ? 3 : 1);
      B.fed -= dt;
      B.fish.position.set(B.bowl.x + Math.cos(B.fishT) * 0.07, B.bowl.y + Math.sin(B.fishT * 2.1) * 0.015, B.bowl.z + Math.sin(B.fishT) * 0.07);
      B.fish.rotation.y = -B.fishT;
      for (const [id, m] of B.guns) m.visible = pl.hasWeapon(id);
      B.vest.visible = !(s.flags.vestAt && g.time - s.flags.vestAt < 600) && pl.armor < 100;
      B.pralinesIM.count = Math.min(PRALINES, g.save.pralines.length);
      B.tvScreen.visible = B.tvOn;
      if (B.tvOn) {
        B.tvT -= dt;
        if (B.tvT <= 0) {
          B.tvT = 0.08;
          const c = B.tvCanvas.getContext('2d');
          if (B.tvMode === 'kart') drawKart(c, 512, 288, s.time); else drawNews(c, 512, 288, g, s.time);
          B.tvTex.needsUpdate = true;
        }
      }
      for (const b of B.bulbs) b.material.emissiveIntensity = B.lightsOff ? 0.05 : 1.6;
    },
    build(B, sys) {
      const { W, D, H } = B;
      B.shell({ floor: concreteTexture(), floorTile: 3, floorRough: 0.5, wall: 0x4a5058, frame: 0x222222, ceiling: 0x2e3135, panels: false, signInside: false });
      const wallM = B.mat(0x4a5058, { roughness: 0.9 });
      flatFront(B, wallM, 0x30353a);
      const steel = B.mat(0x2b2e33, { metalness: 0.6, roughness: 0.45 }), black = B.mat(0x15161a, { roughness: 0.5 });
      const wood = B.mat(0x8a6240, { roughness: 0.7 }), leather = B.mat(0x5b4034, { roughness: 0.55 });
      // Exposed brick on the left, steel beams and ducts overhead.
      B.plane(-W / 2 + 0.02, H / 2, D / 2, D, H, Math.PI / 2, new THREE.MeshStandardMaterial({ map: repeatTex(brickTexture(), D / 1.6, H / 1.6), roughness: 0.9 }));
      for (const z of [4.6, 9.4]) {
        B.box(-W / 2, z - 0.1, W / 2, z + 0.1, H - 0.32, H - 0.28, steel, null, false);
        B.box(-W / 2, z - 0.03, W / 2, z + 0.03, H - 0.3, H, steel, null, false);
      }
      const duct = B.mat(0x9ea4aa, { metalness: 0.7, roughness: 0.35 });
      for (const z of [2.2, 11.8]) {
        const d = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, W, 16), duct);
        d.rotation.z = Math.PI / 2; d.position.set(0, H - 0.35, z);
        B.group.add(d);
      }
      B.bulbs = [];
      for (const [x, z, d] of [[-4.6, 6.6, 0.9], [-4.0, 8.2, 1.1], [3.2, 6.0, 0.8], [4.4, 10.5, 1.0], [-1.0, 11.8, 0.8], [1.6, 3.0, 0.9]]) B.bulbs.push(edison(B, x, z, d));
      // Neon over the TV.
      B.plane(-W / 2 + 0.06, 2.75, 7.5, 2.2, 0.55, Math.PI / 2, glowMat(neonTexture('Praline', '#ff4fa3'), 1.4));

      // -- The case board and its desk (front left).
      B.plane(-W / 2 + 0.05, 1.75, 3.4, 2.5, 1.55, Math.PI / 2, new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.9 }));
      B.box(-W / 2, 2.3, -6.25, 4.5, 0.72, 0.76, wood, null);
      for (const z of [2.4, 4.4]) B.box(-6.9, z - 0.03, -6.3, z + 0.03, 0, 0.72, steel, null, false);
      B.solid(-7, 2, -6, 5);
      laptop(B, -6.6, 2.9, Math.PI / 2, 0.76);
      B.box(-6.85, 4.0, -6.65, 4.2, 0.76, 1.15, steel, null, false);
      const lamp = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.14, 12, 1, true), B.mat(0x1b5e20, { side: THREE.DoubleSide }));
      lamp.position.set(-6.6, 1.15, 4.1); lamp.rotation.z = 0.6;
      B.group.add(lamp);
      chair(B, -5.6, 3.4, 0x222222, 0);
      B.act({ x: -5.3, z: 4.3, r: 0.75, label: 'Tableau d’enquête : où en est l’affaire ?', act: (s) => caseBoard(s) });
      B.act({ x: -5.3, z: 2.6, r: 0.75, label: 'Ordinateur : sauvegarder la partie', act: (s) => {
        const g = s.game;
        s.doAction('Sauvegarde…', 1.2, () => {
          g.persist();
          g.hud.toast(`Partie sauvegardée. Voitures volées : ${g.stats.cars || 0} · braquages : ${g.stats.robberies || 0} · traboules : ${g.stats.traboules || 0}.`);
        }, { anim: 'work', heading: -Math.PI / 2 });
      } });

      // -- Living: TV, sofa, coffee table, rug.
      B.box(-W / 2, 6.3, -6.45, 8.7, 0, 0.5, black, null);
      B.solid(-7, 6, -6, 9);
      B.box(-6.95, 7.0, -6.88, 8.0, 1.0, 2.0, black, null, false);
      B.tvCanvas = document.createElement('canvas');
      B.tvCanvas.width = 512; B.tvCanvas.height = 288;
      B.tvTex = new THREE.CanvasTexture(B.tvCanvas);
      B.tvTex.colorSpace = THREE.SRGBColorSpace;
      B.tvScreen = B.plane(-6.87, 1.5, 7.5, 1.65, 0.93, Math.PI / 2, new THREE.MeshStandardMaterial({ map: B.tvTex, emissive: 0xffffff, emissiveMap: B.tvTex, emissiveIntensity: 0.9 }));
      B.tvScreen.visible = false;
      B.tvOn = false; B.tvT = 0; B.tvMode = 'news';
      B.box(-6.85, 6.75, -6.55, 7.05, 0.5, 0.56, B.mat(0xf5f5f5), null, false); // console
      B.box(-6.85, 8.0, -6.55, 8.3, 0.5, 0.95, black, null, false); // speaker
      hplane(B, -4.3, 0.006, 7.5, 3.6, 3.4, new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#37474f'; c.fillRect(0, 0, w, h); c.strokeStyle = '#ff4fa3'; c.lineWidth = 6; c.strokeRect(10, 10, w - 20, h - 20); c.fillStyle = 'rgba(255,255,255,0.08)'; for (let k = 0; k < 400; k++) c.fillRect(rand() * w, rand() * h, 2, 2); }), roughness: 1 }));
      B.box(-5.2, 6.95, -4.2, 8.05, 0.34, 0.4, B.mat(0x6d4c41, { roughness: 0.6 }), null);
      for (const [x, z] of [[-5.1, 7.05], [-4.3, 7.05], [-5.1, 7.95], [-4.3, 7.95]]) B.box(x - 0.03, z - 0.03, x + 0.03, z + 0.03, 0, 0.34, steel, null, false);
      B.solid(-5, 7, -4, 8);
      B.box(-4.95, 7.3, -4.75, 7.42, 0.4, 0.44, B.mat(0x222222), null, false); // gamepad
      coffeeCup(B, -4.5, 7.7, 0.4);
      const sofa = B.mat(0x5c636b, { roughness: 0.95 });
      B.box(-3.25, 6.0, -2.25, 9.0, 0, 0.42, sofa, null);
      for (const z of [6.0, 7.0, 8.0]) B.box(-3.2, z + 0.04, -2.3, z + 0.96, 0.42, 0.56, B.mat(0x6b737c, { roughness: 1 }), null, false);
      B.box(-2.35, 6.0, -2.05, 9.0, 0, 0.95, sofa, null, false);
      for (const z of [5.85, 9.0]) B.box(-3.25, z, -2.05, z + 0.15, 0, 0.66, sofa, null, false);
      B.solid(-3, 6, -2, 9);
      for (const z of [6.5, 8.5]) B.act({ x: -3.8, z, r: 0.55, label: 'S’affaler dans le canapé', act: (s) => s.sitAt(-2.85, z, -Math.PI / 2) });
      B.act({ x: -3.8, z: 7.5, r: 0.55, label: 'Télé et console', act: (s) => tvMenu(s, B) });

      // -- Wardrobe rail and mirror.
      B.box(-6.75, 9.3, -6.7, 11.2, 1.85, 1.9, steel, null, false);
      for (const z of [9.3, 11.2]) B.box(-6.75, z - 0.02, -6.7, z + 0.02, 0, 1.9, steel, null, false);
      OUTFITS.forEach((o, i) => hangGarment(B, -6.72, 1.82, 9.5 + i * 0.3, Math.PI / 2, o.outfit.jacket || o.outfit.top, i % 2 === 0));
      B.solid(-7, 9, -6, 12);
      B.plane(-6.92, 1.2, 11.65, 0.5, 1.5, Math.PI / 2, new THREE.MeshStandardMaterial({ color: 0xcfd8dc, metalness: 0.9, roughness: 0.08 }));
      B.act({ x: -5.4, z: 10.3, r: 0.9, label: 'Penderie : changer de tenue', act: (s) => wardrobeMenu(s) });

      // -- Bed, nightstand, window (back left).
      B.box(-6.9, 11.7, -4.9, 13.95, 0, 0.3, black, null);
      B.box(-6.85, 11.75, -4.95, 13.9, 0.3, 0.5, B.mat(0xf3f3f3, { roughness: 0.9 }), null, false);
      B.box(-6.87, 11.73, -4.93, 13.1, 0.5, 0.58, B.mat(0x263859, { roughness: 1 }), null, false);
      for (const x of [-6.35, -5.45]) { const p = new THREE.Mesh(pastryGeos().ball, B.mat(0xffffff, { roughness: 1 })); p.scale.set(0.34, 0.08, 0.2); p.position.set(x, 0.58, 13.55); B.group.add(p); }
      B.box(-6.9, 13.85, -4.9, 13.97, 0.3, 1.25, black, null, false);
      B.solid(-7, 12, -5, 14);
      B.box(-4.8, 13.4, -4.3, 13.95, 0, 0.55, wood, null);
      B.solid(-5, 13, -4, 14);
      const nl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.18, 14), B.mat(0xffe0b2, { emissive: 0xffb74d, emissiveIntensity: 0.9 }));
      nl.position.set(-4.55, 0.68, 13.7); B.group.add(nl);
      windowView(B, sys, -3.2, 1.75, 13.97, 1.3, 1.6, Math.PI);
      B.act({ x: -4.1, z: 12.2, r: 0.9, label: 'Dormir jusqu’au matin (sauvegarde)', act: (s) => sleepAt(s, -5.9, 12.9, 0.55, Math.PI, -4.1, 12.2) });

      // -- The praline collection (back wall, centre).
      B.box(-1.6, 13.4, 1.6, 13.95, 0, 0.5, black, null);
      B.box(-1.6, 13.4, 1.6, 13.95, 2.1, 2.2, black, null, false);
      for (const x of [-1.6, 1.6]) B.box(x - 0.04, 13.4, x + 0.04, 13.95, 0.5, 2.1, black, null, false);
      B.box(-1.56, 13.9, 1.56, 13.95, 0.5, 2.1, B.mat(0x3d1027, { roughness: 0.8 }), null, false);
      for (const y of [0.95, 1.45]) B.box(-1.56, 13.45, 1.56, 13.92, y - 0.02, y, glass(0.35), null, false);
      B.plane(0, 1.3, 13.41, 3.2, 1.6, 0, glass(0.14));
      B.solid(-2, 13, 2, 14);
      const praline = new THREE.SphereGeometry(0.06, 12, 10);
      const stand = [];
      const items = [];
      for (let i = 0; i < PRALINES; i++) {
        const row = Math.floor(i / 7), col = i % 7;
        const x = -1.2 + col * 0.4, y = [0.5, 0.95, 1.45][row], z = 13.67;
        items.push({ x, y: y + 0.1, z, sx: 1, sy: 0.85, sz: 1, c: 0xe0559a });
        stand.push({ x, y: y + 0.02, z, sx: 0.05, sy: 0.04, sz: 0.05, c: 0xe8c76a });
      }
      inst(B, pastryGeos().cyl, stand, { rough: 0.3, metal: 0.8 });
      B.pralinesIM = inst(B, praline, items, { rough: 0.25, emissive: 0x3a0a20 });
      B.plaqueCanvas = document.createElement('canvas');
      B.plaqueCanvas.width = 512; B.plaqueCanvas.height = 64;
      B.plaqueTex = new THREE.CanvasTexture(B.plaqueCanvas);
      B.plaqueTex.colorSpace = THREE.SRGBColorSpace;
      B.plane(0, 2.38, 13.9, 2.6, 0.32, Math.PI, glowMat(B.plaqueTex, 0.5));
      B.act({ x: 0, z: 12.4, r: 1.0, label: 'Admirer la collection de pralines', act: (s) => {
        const n = s.game.save.pralines.length;
        s.game.hud.toast(n >= PRALINES ? 'La collection est complète : les vingt pralines roses de Lyon brillent dans la vitrine.' : `${n} / ${PRALINES} pralines dans la vitrine. Il en reste ${PRALINES - n} cachées en ville.`);
      } });

      // -- Kitchenette (back right), bar table, goldfish.
      B.box(2.6, 13.3, 6.1, 13.95, 0, 0.9, B.mat(0x263238, { roughness: 0.6 }), null);
      B.box(2.55, 13.25, 6.1, 13.97, 0.9, 0.94, B.mat(0xb0bec5, { metalness: 0.6, roughness: 0.25 }), null, false);
      B.box(3.9, 13.4, 4.5, 13.85, 0.93, 0.95, B.mat(0x90a4ae, { metalness: 0.9, roughness: 0.2 }), null, false); // sink
      B.box(4.9, 13.4, 5.6, 13.85, 0.94, 0.95, black, null, false); // hob
      B.box(2.8, 13.45, 3.2, 13.85, 0.94, 1.3, B.mat(0x212121, { metalness: 0.5, roughness: 0.3 }), null, false); // coffee machine
      B.box(5.15, 13.4, 5.95, 13.9, 1.55, 1.95, B.mat(0xeceff1, { roughness: 0.4 }), null, false); // microwave on a shelf
      B.box(2.6, 13.6, 6.1, 13.95, 1.5, 1.55, wood, null, false);
      for (let k = 0; k < 6; k++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 10), B.mat([0xe0559a, 0xffffff, 0x263238][k % 3], { roughness: 0.4 })); m.position.set(2.8 + k * 0.3, 1.6, 13.78); B.group.add(m); }
      B.box(6.15, 12.3, 6.95, 13.95, 0, 2.0, B.mat(0xcfd8dc, { metalness: 0.7, roughness: 0.3 }), null);
      B.box(6.12, 12.4, 6.15, 13.85, 1.15, 1.2, B.mat(0x90a4ae, { metalness: 0.9 }), null, false);
      B.solid(2, 13, 7, 14); B.solid(6, 12, 7, 14);
      B.act({ x: 3.3, z: 12.4, r: 0.75, label: 'Un café serré', act: (s) => s.doAction('La machine siffle…', 1.8, () => { s.game.player.stamina = 1; s.heal(5, 'Un café serré : vous voilà d’attaque (+5 santé).'); }, { anim: 'work', heading: 0, sound: () => s.game.audio.noiseBurst(1.5, 2500, 0.1) }) });
      B.act({ x: 5.2, z: 12.3, r: 0.75, label: 'Frigo : quenelle au micro-ondes', act: (s) => {
        const g = s.game;
        if (s.flags.fridgeAt && g.time - s.flags.fridgeAt < 150) { g.hud.toast('Le frigo est vide. Il reste une moutarde et un citron triste.'); return; }
        s.doAction('Bip… bip… bip…', 3, () => { s.flags.fridgeAt = g.time; g.audio.beep(); s.heal(30, 'Une quenelle sauce Nantua, réchauffée : +30 santé.'); }, { anim: 'work', heading: Math.PI / 2 });
      } });
      B.box(3.8, 10.2, 5.2, 10.8, 1.02, 1.06, wood, null);
      B.cyl(4.5, 10.5, 0.05, 0, 1.02, steel, null, 10);
      B.cyl(4.5, 10.5, 0.25, 0, 0.03, steel, null, 20);
      B.solid(4, 10, 5, 11);
      chair(B, 3.4, 10.5, 0x222222, 0); chair(B, 5.6, 10.5, 0x222222, 0);
      const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 14), new THREE.MeshStandardMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.3, roughness: 0.05, depthWrite: false }));
      bowl.position.set(4.75, 1.2, 10.5); B.group.add(bowl);
      const water = new THREE.Mesh(new THREE.CircleGeometry(0.14, 18), new THREE.MeshStandardMaterial({ color: 0x81d4fa, transparent: true, opacity: 0.5 }));
      water.rotation.x = -Math.PI / 2; water.position.set(4.75, 1.26, 10.5); B.group.add(water);
      B.bowl = { x: 4.75, y: 1.17, z: 10.5 };
      B.fish = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), B.mat(0xff8f00, { emissive: 0x6d2800, emissiveIntensity: 0.4 }));
      B.fish.scale.set(1.6, 1, 0.7);
      B.group.add(B.fish);
      B.fishT = 0; B.fed = 0;
      B.act({ x: 4.5, z: 9.4, r: 0.7, label: 'Nourrir Bocuse, le poisson rouge', act: (s) => { B.fed = 6; s.game.hud.toast('Bocuse se jette sur les paillettes. Il a l’air de vous avoir pardonné.'); } });

      // -- Weapons wall and workbench (right).
      const peg = canvasTex(256, 128, (c, w, h) => {
        c.fillStyle = '#c8a97e'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#6d5435'; for (let y = 6; y < h; y += 10) for (let x = 6; x < w; x += 10) c.fillRect(x, y, 2, 2);
        c.fillStyle = 'rgba(0,0,0,0.28)';
        c.fillRect(30, 30, 50, 10); c.fillRect(40, 38, 12, 22);
        c.fillRect(100, 26, 70, 14); c.fillRect(120, 40, 10, 30);
        c.fillRect(30, 84, 200, 9); c.fillRect(30, 92, 60, 14);
      });
      B.plane(6.96, 1.9, 7.5, 3.6, 1.8, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: peg, roughness: 0.9 }));
      const metal = B.mat(0x1c1d20, { metalness: 0.7, roughness: 0.35 }), grip = B.mat(0x3e2723, { roughness: 0.6 });
      B.guns = [];
      for (const [id, y, z] of [['pistol', 2.3, 8.6], ['smg', 2.3, 7.2], ['shotgun', 1.55, 7.6]]) {
        const gun = gunShape(id, metal, grip);
        gun.scale.setScalar(id === 'pistol' ? 1.6 : 1.3);
        gun.position.set(6.9, y, z);
        gun.rotation.y = Math.PI / 2;
        B.group.add(gun);
        B.guns.push([id, gun]);
      }
      B.box(6.1, 5.9, 6.95, 9.1, 0.88, 0.94, wood, null);
      for (const z of [6.0, 9.0]) B.box(6.15, z - 0.04, 6.9, z + 0.04, 0, 0.88, steel, null, false);
      B.solid(6, 6, 7, 9);
      const ammo = [];
      for (let k = 0; k < 9; k++) ammo.push({ x: 6.35 + (k % 3) * 0.18, y: 1.0 + Math.floor(k / 3) * 0.12, z: 6.2 + (k % 2) * 0.2, sx: 0.16, sy: 0.11, sz: 0.12, c: [0x33691e, 0xb71c1c, 0xf9a825][k % 3] });
      inst(B, pastryGeos().box, ammo, { rough: 0.6 });
      B.vest = propGroup(B, 6.75, 1.25, 8.7, -Math.PI / 2, 0.3, (add) => {
        add(new THREE.BoxGeometry(0.46, 0.56, 0.2), B.mat(0x37474f, { roughness: 0.8 }), 0, 0.3, 0);
        add(new THREE.BoxGeometry(0.3, 0.3, 0.04), B.mat(0x263238, { roughness: 0.7 }), 0, 0.34, 0.11);
        add(new THREE.BoxGeometry(0.4, 0.04, 0.22), B.mat(0xfafafa, { roughness: 0.6 }), 0, 0.12, 0);
      });
      B.group.add(B.vest);
      B.act({ x: 5.3, z: 6.6, r: 0.8, label: 'Caisse de munitions : recharger', act: (s) => ammoCrate(s) });
      B.act({ x: 5.3, z: 8.4, r: 0.8, label: 'Gilet pare-balles de rechange', act: (s) => spareVest(s) });

      // -- Safe, telescope, window (front right).
      B.box(6.15, 4.15, 6.95, 4.95, 0, 1.05, B.mat(0x37474f, { metalness: 0.6, roughness: 0.35 }), null);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 20), B.mat(0xc9a227, { metalness: 0.9, roughness: 0.25 }));
      wheel.position.set(6.13, 0.6, 4.55); wheel.rotation.y = Math.PI / 2; B.group.add(wheel);
      B.box(6.1, 4.25, 6.15, 4.4, 0.78, 0.92, B.mat(0x111111), null, false);
      B.solid(6, 4, 7, 5);
      B.act({ x: 5.3, z: 4.55, r: 0.8, label: (s) => `Coffre-fort (${formatMoney(s.game.stash)} à l’abri)`, act: (s) => safeMenu(s) });
      windowView(B, sys, 6.97, 1.75, 2.4, 2.0, 1.7, -Math.PI / 2);
      const scope = new THREE.Group();
      for (let k = 0; k < 3; k++) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.25, 6), steel); const a = (k / 3) * Math.PI * 2; leg.position.set(Math.cos(a) * 0.2, 0.6, Math.sin(a) * 0.2); leg.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); scope.add(leg); }
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.8, 14), B.mat(0xeceff1, { metalness: 0.4, roughness: 0.3 }));
      tube.position.set(0.1, 1.3, 0); tube.rotation.z = -1.25; scope.add(tube);
      scope.position.set(6.4, 0, 3.1);
      B.group.add(scope);
      B.solid(6, 3, 7, 4);
      B.act({ x: 5.2, z: 3.2, r: 0.75, label: 'Télescope : observer la ville', act: (s) => telescope(s) });

      // -- Punching bag, shower door, coat hooks.
      B.bag = new THREE.Group();
      B.bag.position.set(2.5, H, 3.5);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6), steel);
      chain.position.y = -0.5; B.bag.add(chain);
      const sack = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.1, 18), B.mat(0xb71c1c, { roughness: 0.45 }));
      sack.position.y = -1.55; sack.castShadow = true; B.bag.add(sack);
      for (const y of [-1.05, -2.05]) { const band = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.05, 18), B.mat(0x111111)); band.position.y = y; B.bag.add(band); }
      B.group.add(B.bag);
      B.bagT = 0; B.bagAmp = 0;
      B.solid(2, 3, 3, 4);
      B.act({ x: 2.5, z: 2.35, r: 0.9, label: 'Taper dans le sac de frappe', act: (s) => punchBag(s, B) });
      B.plane(-4, 1.05, 0.03, 0.9, 2.1, 0, B.mat(0x546e7a, { roughness: 0.5 }));
      B.plane(-4, 1.75, 0.04, 0.35, 0.2, 0, new THREE.MeshStandardMaterial({ map: canvasTex(64, 36, (c, w, h) => { c.fillStyle = '#eceff1'; c.fillRect(0, 0, w, h); c.fillStyle = '#263238'; c.font = 'bold 16px sans-serif'; c.textAlign = 'center'; c.fillText('DOUCHE', w / 2, 24); }) }));
      B.act({ x: -4, z: 0.9, r: 0.8, label: 'Prendre une douche', act: (s) => s.doAction('Une douche brûlante…', 4, () => { s.flags.washed = true; s.game.cam.drunk = 0; s.heal(10, 'Propre comme un sou neuf (+10 santé).'); }, { anim: 'idle', heading: Math.PI, sound: () => s.game.audio.noiseBurst(3.5, 1800, 0.12) }) });
      for (let k = 0; k < 3; k++) {
        B.box(1.6 + k * 0.4, 0.02, 1.64 + k * 0.4, 0.1, 1.7, 1.74, steel, null, false);
        if (k < 2) hangGarment(B, 1.62 + k * 0.4, 1.68, 0.12, 0, [0x212121, 0x795548][k], k === 1);
      }
      B.box(1.5, 0.05, 2.7, 0.4, 0, 0.35, wood, null, false); // shoe rack
      inst(B, pastryGeos().box, [0, 1, 2, 3].map((k) => ({ x: 1.7 + k * 0.28, y: 0.4, z: 0.2, sx: 0.12, sy: 0.1, sz: 0.28, c: [0xf2f2f2, 0x212121, 0xe0559a, 0x6d4c41][k] })));
      painting(B, 3.6, 2.45, 13.96, 1.0, 0.6, Math.PI, 5);

      B.light(-4.2, 7.5, 0xffd9a0, 26);
      B.light(3.6, 7.0, 0xffe2b8, 24);
      B.light(-1.0, 11.8, 0xffd9a0, 22);
      for (const [x, z] of [[-1, 3], [0.5, 6.5], [-1, 9.5], [2.5, 8], [3, 12]]) B.spot(x, z);
    },
  };
}

// ---- Pâtisserie Tatie Rose -------------------------------------------------------------
const TATIE_OUTFIT = { female: true, skin: 0xf3d2bf, hair: 0xe0e0e0, hairStyle: 'bun', top: 0xf8bbd0, jacket: null, bottom: 0x6d4c41, legs: 'skirt', shoes: 0x5d4037, hat: null, bag: null, build: 1.06 };
const APRON = { jacket: null, bag: null, hat: 0xffffff, top: 0xffffff, bottom: 0x37474f, legs: 'pants', sleeves: 'short' };

const TATIE_MENU = [
  { label: 'Tarte aux pralines de Tatie', price: 6, heal: 35, stamina: true, msg: 'La tarte aux pralines de Tatie : rose, fondante, encore tiède (+35 santé).' },
  { label: 'Brioche de Saint-Genix', price: 5, heal: 25 },
  { label: 'Coussin de Lyon', price: 3, heal: 10, msg: 'Un coussin de Lyon, vert comme la soie des canuts (+10 santé).' },
  { label: 'Sachet de bugnes', price: 3, heal: 15, msg: 'Des bugnes croustillantes : le sucre glace jusqu’aux oreilles (+15 santé).' },
  { label: 'Macaron à la praline', price: 2, heal: 8 },
  { label: 'Chocolat chaud à l’ancienne', price: 4, heal: 12, drink: true },
];

const TATIE_LINES = [
  'Tu as maigri, mon chéri. Assieds-toi, je t’apporte une part.',
  'Les Sucrerouge ? Des voleurs. Leur praline a un goût de colle.',
  'Mon pâtissier Momo dit que tu as du talent au chaudron. Essaie, au fond !',
  'Pistache a encore dormi dans la vitrine. Ne le dis pas aux clients.',
  'Quand j’ai ouvert en 1962, une praline coûtait un centime. Un centime !',
];

function tatieTalk(s) {
  const g = s.game, m = g.missions;
  const items = [];
  if (!m.active && m.index < MISSIONS.length) {
    items.push({ label: `Mission : « ${MISSIONS[m.index].title} »`, price: 0, action: () => {
      if (g.police.wanted > 0) { g.hud.toast('Tatie Rose : « Pas avec la police aux trousses, mon chéri ! Va d’abord les semer. »'); return false; }
      g.hud.closeShop();
      s.leave();
      setTimeout(() => { if (!g.interior && !m.active && !g.player.dead) m.start(m.index); }, 1200);
      return true;
    } });
  }
  items.push({ label: 'Demander un indice sur les pralines', price: 0, action: () => {
    g.hud.closeShop();
    if (s.flags.tatieHintAt && g.time - s.flags.tatieHintAt < 240) { g.hud.toast('Tatie Rose : « Je t’ai déjà tout dit. Repasse plus tard, j’aurai des nouvelles. »'); return true; }
    s.flags.tatieHintAt = g.time;
    revealPralines(s, 2, 'Tatie Rose');
    return true;
  } });
  items.push({ label: 'Lui faire la bise', price: 0, action: () => { g.hud.closeShop(); s.heal(5); g.hud.toast(`Tatie Rose : « ${rand.pick(TATIE_LINES)} » (+5 santé)`); return true; } });
  g.hud.shop('Tatie Rose', m.active ? `« Tu devrais être en train de t’occuper de « ${m.active.def.title} », toi ! »` : `« ${rand.pick(TATIE_LINES)} »`, items);
}

function cookJob(s, B, kind) {
  const g = s.game, key = kind === 'pot' ? 'potAt' : 'ovenAt';
  if (s.flags[key] && g.time - s.flags[key] < 120) { g.hud.toast(kind === 'pot' ? 'Momo : « Le cuivre doit refroidir. Reviens dans un moment ! »' : 'Momo : « Le four est plein, attends la prochaine fournée. »'); return; }
  const steps = kind === 'pot'
    ? [['Cuire le sucre à 118 °C : arrêtez pile sur le rose', 0.8, [0.55, 0.68]], ['Enrober les amandes : remuez au bon moment', 1.0, [0.44, 0.56]], ['Sabler et lustrer : le dernier tour de spatule', 1.2, [0.63, 0.73]]]
    : [['Abaisser la pâte sablée', 0.8, [0.5, 0.64]], ['Garnir de pralines fondues', 1.0, [0.58, 0.7]], ['Sortir les tartes du four, pas trop cuites', 1.2, [0.4, 0.5]]];
  const at = kind === 'pot' ? { x: -4.2, z: 11 } : { x: 5.15, z: 11 };
  const back = onSeat(s, at.x, at.z, kind === 'pot' ? -Math.PI / 2 : Math.PI / 2);
  let good = 0;
  B.cooking = kind;
  const step = (i) => s.doMeter(steps[i][0], steps[i][1], steps[i][2], (res) => {
    if (res === 'parfait') { good++; g.audio.beep(); } else g.audio.click();
    if (kind === 'pot') g.audio.sizzle(0.6);
    if (i < 2) { step(i + 1); return; }
    back();
    B.cooking = null;
    s.flags[key] = g.time;
    if (!good) { g.hud.toast(kind === 'pot' ? 'Le sucre a brûlé : une odeur de caramel noir envahit le labo. Momo ouvre la fenêtre.' : 'Tartes trop cuites. Momo : « On les mangera entre nous. »'); return; }
    const pay = kind === 'pot' ? 10 + good * 8 : 8 + good * 6;
    g.addMoney(pay);
    s.heal(6);
    g.hud.toast(kind === 'pot'
      ? `${good === 3 ? 'Des pralines roses parfaites, brillantes comme des bijoux !' : 'De bonnes pralines roses.'} Tatie vous achète le sachet ${pay} € (et vous en goûtez une, +6 santé).`
      : `${good === 3 ? 'Une fournée parfaite.' : 'Les tartes sont bonnes.'} Tatie vous donne ${pay} € pour l’aide (+6 santé avec la part du chef).`);
  }, { anim: 'work', heading: kind === 'pot' ? -Math.PI / 2 : Math.PI / 2 });
  step(0);
}

function patisserie() {
  return {
    id: 'patisserie', brand: 'patisserie', size: [14, 14], height: 3.6,
    street: { poi: 'tatie', width: 8 },
    welcome: 'la vitrine rose, le salon de thé et, au fond, le laboratoire à pralines.',
    onEnter(s) {
      const m = s.game.missions;
      if (!m.active && m.index < MISSIONS.length) setTimeout(() => s.game.hud.toast(`Tatie Rose vous fait signe depuis le comptoir : mission « ${MISSIONS[m.index].title} » (parlez-lui).`), 2500);
    },
    update(s, dt) {
      const B = s.current.B, g = s.game;
      walkCat(s, dt);
      const t = s.time;
      B.potTop.material.emissiveIntensity = B.cooking === 'pot' ? 0.7 + Math.sin(t * 9) * 0.15 : 0.25;
      B.flame.material.emissiveIntensity = B.cooking === 'pot' ? 2.2 + Math.sin(t * 23) * 0.4 : 0.9;
      B.ovenGlow.material.emissiveIntensity = B.cooking === 'oven' ? 1.4 + Math.sin(t * 5) * 0.2 : 0.6;
      B.steamT -= dt;
      if (B.steamT <= 0) {
        B.steamT = B.cooking === 'pot' ? 0.25 : 1.6;
        g.effects.smoke(new THREE.Vector3(B.ox - 5.5 + rand.range(-0.2, 0.2), 1.4, B.oz + 11 + rand.range(-0.2, 0.2)), 0.95, 0.5);
      }
      B.spatula.rotation.y = B.cooking === 'pot' ? t * 4 : 0.6;
    },
    build(B, sys) {
      const { W, D, H } = B;
      B.shell({ floor: tileTexture('#f6f1e7', '#2b2b2b', 8, 'rgba(0,0,0,0.15)'), floorTile: 2, wall: 0xfbe4ec, frame: 0xc2185b, ceiling: 0xfff8f0, panels: false });
      const pink = B.mat(0xe0559a, { roughness: 0.5 }), cream = B.mat(0xfff3e0, { roughness: 0.6 }), white = B.mat(0xffffff, { roughness: 0.5 });
      const gold = B.mat(0xc9a227, { metalness: 0.85, roughness: 0.3 }), marble = B.mat(0xf2efe9, { roughness: 0.15 });
      // Striped wallpaper above a pink wainscot.
      const paper = new THREE.MeshStandardMaterial({ map: repeatTex(stripes('#fbe4ec', '#f8d0df'), 6, 1), roughness: 0.9 });
      for (const sx of [-1, 1]) {
        B.plane(sx * (W / 2 - 0.02), 2.4, 4, 8, 2.4, -sx * Math.PI / 2, paper);
        B.box(sx * W / 2 - (sx > 0 ? 0.06 : 0), 0, sx * W / 2 + (sx > 0 ? 0 : 0.06), 8, 0, 1.15, B.mat(0xf48fb1, { roughness: 0.5 }), null, false);
        B.box(sx * W / 2 - (sx > 0 ? 0.08 : 0), 0, sx * W / 2 + (sx > 0 ? 0 : 0.08), 8, 1.13, 1.18, white, null, false);
      }
      // Two pink chandeliers.
      for (const [x, z] of [[-1, 3.5], [-5.6, 2.9]]) {
        B.box(x - 0.01, z - 0.01, x + 0.01, z + 0.01, H - 0.5, H, gold, null, false);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.02, 8, 24), gold);
        ring.rotation.x = Math.PI / 2; ring.position.set(x, H - 0.55, z); B.group.add(ring);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffe0ec, emissive: 0xff9ec7, emissiveIntensity: 1.2 }));
          b.position.set(x + Math.cos(a) * 0.32, H - 0.5, z + Math.sin(a) * 0.32); B.group.add(b);
        }
      }

      // -- The window displays: tiered cakes.
      for (const sx of [-1, 1]) {
        B.box(sx * 2.6, 0.15, sx * 5.8, 0.95, 0, 0.75, cream, null);
        B.box(sx * 2.6, 0.15, sx * 5.8, 0.95, 0.75, 0.79, pink, null, false);
        for (const [dx, tiers] of [[3.4, 3], [4.5, 2], [5.3, 4]]) {
          const x = sx * dx;
          B.cyl(x, 0.55, 0.05, 0.79, 0.95, gold, null, 10);
          for (let k = 0; k < tiers; k++) B.cyl(x, 0.55, 0.26 - k * 0.05, 0.95 + k * 0.13, 1.06 + k * 0.13, k % 2 ? B.mat(0xf8bbd0) : white, null, 20);
          const top = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), B.mat(0xe0559a, { emissive: 0x5a0a2a, emissiveIntensity: 0.5 }));
          top.position.set(x, 1.0 + tiers * 0.13, 0.55); B.group.add(top);
        }
      }
      B.solid(-6, 0, -3, 1); B.solid(3, 0, 6, 1);

      // -- The display counter (glass case) and the till.
      B.box(-4, 5.0, 2, 5.95, 0, 0.35, pink, null);
      B.box(-4.02, 4.98, 2.02, 5.97, 0.35, 0.38, gold, null, false);
      B.box(-3.98, 5.02, 1.98, 5.93, 0.38, 0.39, white, null, false);
      B.box(-4, 5.0, 2, 5.95, 1.1, 1.13, glass(0.35), null, false);
      B.plane(-1, 0.75, 5.0, 6, 0.74, 0, glass(0.16));
      B.plane(-1, 0.75, 5.95, 6, 0.74, Math.PI, glass(0.12));
      for (const x of [-4, 2]) B.box(x - 0.02, 5.0, x + 0.02, 5.95, 0.38, 1.12, gold, null, false);
      B.box(-3.98, 5.02, 1.98, 5.9, 0.62, 0.64, glass(0.4), null, false);
      B.solid(-4, 5, 2, 6);
      const lists = { croissant: [], eclair: [], box: [], cyl: [], ball: [] };
      const rows = [['tartP', 'brioche', 'tartP', 'mac', 'reli', 'tartF', 'mac'], ['eclairP', 'tartP', 'mille', 'flan', 'tartL', 'eclairC', 'tartC']];
      rows.forEach((kinds, r) => kinds.forEach((k, i) => pastryTray(lists, k, -3.55 + i * 0.83, r ? 0.38 : 0.64, 5.45)));
      const geos = pastryGeos();
      for (const k of Object.keys(lists)) if (lists[k].length) inst(B, geos[k], lists[k], { rough: 0.55 });
      B.box(2.1, 5.2, 4.0, 5.95, 0, 1.0, white, null);
      B.box(2.08, 5.18, 4.02, 5.97, 1.0, 1.04, marble, null, false);
      B.solid(2, 5, 4, 6);
      const reg = propGroup(B, 3.2, 1.04, 5.55, Math.PI, 0.12, (add) => {
        add(new THREE.BoxGeometry(0.42, 0.18, 0.34), gold, 0, 0.09, 0);
        add(new THREE.BoxGeometry(0.36, 0.1, 0.12), B.mat(0x3e2723), 0, 0.22, -0.1, -0.5);
      });
      B.group.add(reg);
      const till = B.till({ x: 3.2, z: 5.5, cash: [60, 160] });
      // Behind: shelves of praline boxes, the "Maison fondée en 1962" sign.
      shelf(B, -6, 7.05, -1.2, 7.75, 2.1, ['#e0559a', '#f8bbd0', '#ffffff', '#ad1457', '#c9a227'], 62, 0xfff3e0);
      shelf(B, 1.2, 7.05, 6, 7.75, 2.1, ['#ad1457', '#ffffff', '#e0559a', '#c9a227', '#f8bbd0'], 63, 0xfff3e0);
      B.plane(0, 3.12, 8.37, 4.4, 0.5, Math.PI, new THREE.MeshStandardMaterial({ map: canvasTex(512, 64, (c, w, h) => { c.fillStyle = '#ad1457'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffe9f2'; c.font = 'italic bold 34px Georgia, serif'; c.textAlign = 'center'; c.fillText('Tatie Rose · Maison fondée en 1962', w / 2, 44); }), roughness: 0.6 }));
      B.npc('manager', -1, 6.55, Math.PI, { name: 'Tatie Rose', outfit: TATIE_OUTFIT });
      B.npc('cashier', 3.1, 6.55, Math.PI, { name: 'Lucas, l’apprenti', till, outfit: APRON });
      B.act({ x: -1.6, z: 4.25, r: 0.85, label: 'Parler à Tatie Rose', act: (s) => tatieTalk(s) });
      B.act({ x: 0.8, z: 4.25, r: 0.85, label: 'Commander (tartes, brioches, coussins…)', act: (s) => menu(s, 'Pâtisserie Tatie Rose', 'Tout est fait maison, ce matin, avec les pralines retrouvées.', TATIE_MENU, 'Lucas') });

      // -- Tea room (left): banquette, two marble tables, photos.
      B.box(-W / 2, 1.0, -6.45, 4.8, 0, 0.45, B.mat(0xad1457, { roughness: 0.7 }), null);
      B.box(-W / 2, 1.0, -6.85, 4.8, 0.45, 1.05, B.mat(0xc2185b, { roughness: 0.8 }), null, false);
      B.solid(-7, 1, -6.5, 5);
      for (const z of [1.9, 3.9]) {
        B.cyl(-5.55, z, 0.38, 0.72, 0.76, marble, null, 24);
        B.cyl(-5.55, z, 0.04, 0, 0.72, gold, null, 10);
        B.cyl(-5.55, z, 0.2, 0, 0.03, gold, null, 18);
        B.solid(-6, z - 0.5, -5, z + 0.5);
        chair(B, -4.75, z, 0xf8bbd0, 0);
        coffeeCup(B, -5.7, z - 0.1, 0.76);
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.015, 18), white);
        plate.position.set(-5.4, 0.77, z + 0.1); B.group.add(plate);
        const tart = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16), B.mat(0xd9437a));
        tart.position.set(-5.4, 0.79, z + 0.1); B.group.add(tart);
      }
      B.npc('customer', -6.5, 1.9, Math.PI / 2, { sit: true, outfit: { female: true, hairStyle: 'bun', hair: 0xbdbdbd, jacket: 0x6d4c41 } });
      B.npc('customer', -6.5, 3.9, Math.PI / 2, { sit: true });
      for (let k = 0; k < 3; k++) painting(B, -W / 2 + 0.04, 2.3, 2.7 + k * 1.1, 0.7, 0.5, Math.PI / 2, 20 + k);
      // A photo of Tatie and little Nicolito.
      B.plane(W / 2 - 0.04, 2.3, 5.6, 0.6, 0.75, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(128, 160, (c, w, h) => {
        c.fillStyle = '#f5e6c8'; c.fillRect(0, 0, w, h); c.fillStyle = '#8d6e63'; c.fillRect(8, 8, w - 16, h - 40);
        c.fillStyle = '#f3d2bf'; c.beginPath(); c.arc(44, 56, 16, 0, Math.PI * 2); c.fill(); c.fillStyle = '#e0e0e0'; c.beginPath(); c.arc(44, 46, 15, Math.PI, 0); c.fill();
        c.fillStyle = '#f8bbd0'; c.fillRect(28, 72, 32, 46);
        c.fillStyle = '#e8b996'; c.beginPath(); c.arc(86, 76, 11, 0, Math.PI * 2); c.fill(); c.fillStyle = '#2b1d14'; c.beginPath(); c.arc(86, 70, 11, Math.PI, 0); c.fill();
        c.fillStyle = '#e0559a'; c.fillRect(76, 87, 20, 31);
        c.fillStyle = '#5d4037'; c.font = 'italic 13px Georgia, serif'; c.textAlign = 'center'; c.fillText('Nicolito, 1999', w / 2, h - 14);
      }) }));
      B.act({ x: 6.1, z: 5.6, r: 0.6, label: 'Regarder la vieille photo', act: (s) => s.game.hud.toast('Tatie Rose et vous, petit, une praline dans chaque main. « Il avait déjà les joues roses », dit Tatie.') });
      // Shelves of jars and boxes for sale (right).
      shelf(B, 6, 1.4, 7, 4.6, 2.0, ['#e0559a', '#f8bbd0', '#ffffff', '#c9a227', '#8d6e63'], 19, 0xffffff);
      cat(B, 0xd9a066, 2.4, 5.4, 1.6, 4.2);
      for (const [x, z] of [[-2.5, 2.5], [1.5, 2.8], [4.5, 3.5], [-3.5, 4.2], [0, 1.5]]) B.spot(x, z);
      B.npc('customer', 1.4, 3.6, Math.PI);

      // -- Partition to the kitchen.
      B.wallX(8, -W / 2, W / 2, B.mat(0xfbe4ec, { roughness: 0.9 }), [[-1, 1]]);
      B.plane(0, 2.64, 8.36, 1.7, 0.26, Math.PI, new THREE.MeshStandardMaterial({ map: canvasTex(256, 40, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#ad1457'; c.font = 'bold 22px Georgia, serif'; c.textAlign = 'center'; c.fillText('LABORATOIRE', w / 2, 28); }) }));

      // -- The kitchen: copper pot, marble table, deck oven, mixer, jars.
      hplane(B, 0, 0.004, 11.5, W, 5, new THREE.MeshStandardMaterial({ map: repeatTex(tileTexture('#e9ecef', '#dfe3e6', 4), 7, 2.5), roughness: 0.3 }));
      B.plane(0, 1.6, 13.97, W, 3.2, Math.PI, new THREE.MeshStandardMaterial({ map: repeatTex(tileTexture('#ffffff', '#f1f1f1', 8, 'rgba(0,0,0,0.12)'), 7, 1.6), roughness: 0.2 }));
      const steel = B.mat(0xb0bec5, { metalness: 0.8, roughness: 0.3 });
      B.box(-6.3, 10.3, -4.95, 11.7, 0, 0.75, steel, null);
      B.solid(-7, 10, -5, 12);
      B.flame = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.03, 6, 20), new THREE.MeshStandardMaterial({ color: 0x40c4ff, emissive: 0x2979ff, emissiveIntensity: 0.9 }));
      B.flame.rotation.x = Math.PI / 2; B.flame.position.set(-5.5, 0.77, 11); B.group.add(B.flame);
      const copper = B.mat(0xb87333, { metalness: 0.85, roughness: 0.28 });
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.45, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 0.85, roughness: 0.28, side: THREE.DoubleSide }));
      pot.position.set(-5.5, 1.02, 11); pot.castShadow = true; B.group.add(pot);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 8, 28), copper);
      rim.rotation.x = Math.PI / 2; rim.position.set(-5.5, 1.245, 11); B.group.add(rim);
      for (const sz of [-1, 1]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.015, 6, 12, Math.PI), copper); h.position.set(-5.5, 1.2, 11 + sz * 0.55); h.rotation.y = Math.PI / 2; B.group.add(h); }
      B.potTop = new THREE.Mesh(new THREE.CircleGeometry(0.47, 24), new THREE.MeshStandardMaterial({ color: 0xe0559a, emissive: 0xff4fa3, emissiveIntensity: 0.25, roughness: 0.25 }));
      B.potTop.rotation.x = -Math.PI / 2; B.potTop.position.set(-5.5, 1.16, 11); B.group.add(B.potTop);
      inst(B, new THREE.SphereGeometry(0.025, 8, 6), Array.from({ length: 40 }, () => ({ x: -5.5 + rand.range(-0.36, 0.36), y: 1.175, z: 11 + rand.range(-0.36, 0.36), c: 0xd9437a })), { rough: 0.3 });
      B.spatula = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 6), B.mat(0x8d6e63));
      handle.position.set(0.2, 0.25, 0); handle.rotation.z = -0.6; B.spatula.add(handle);
      B.spatula.position.set(-5.5, 1.1, 11); B.group.add(B.spatula);
      B.steamT = 0;
      B.act({ x: -4.2, z: 11, r: 0.85, label: 'Cuire des pralines roses au chaudron', act: (s) => cookJob(s, B, 'pot') });
      // Marble table.
      B.box(-2, 11, 2, 12, 0.86, 0.92, marble, null);
      for (const [x, z] of [[-1.9, 11.1], [1.9, 11.1], [-1.9, 11.9], [1.9, 11.9]]) B.box(x - 0.04, z - 0.04, x + 0.04, z + 0.04, 0, 0.86, steel, null, false);
      B.solid(-2, 11, 2, 12);
      const dough = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.02, 24), B.mat(0xf3dfb5, { roughness: 0.9 }));
      dough.position.set(-0.8, 0.93, 11.5); B.group.add(dough);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 12), B.mat(0xc8a46b));
      pin.rotation.z = Math.PI / 2; pin.position.set(-0.8, 0.98, 11.25); B.group.add(pin);
      for (let k = 0; k < 4; k++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.006, 6, 20), steel);
        ring.rotation.x = Math.PI / 2; ring.position.set(0.3 + k * 0.25, 0.93, 11.35); B.group.add(ring);
      }
      for (const [x, c] of [[1.1, 0xffffff], [1.6, 0xe0559a]]) {
        const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xeceff1, metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide }));
        bowl.position.set(x, 1.08, 11.7); B.group.add(bowl);
        const cream2 = new THREE.Mesh(new THREE.CircleGeometry(0.14, 16), B.mat(c));
        cream2.rotation.x = -Math.PI / 2; cream2.position.set(x, 1.02, 11.7); B.group.add(cream2);
      }
      B.npc('cook', 0, 12.45, Math.PI, { name: 'Momo, le pâtissier', anim: 'work', outfit: APRON });
      // Deck oven.
      B.box(5.8, 9.4, 6.95, 12.6, 0, 2.3, B.mat(0x37474f, { metalness: 0.5, roughness: 0.4 }), null);
      B.solid(6, 9, 7, 13);
      for (const y of [0.7, 1.45]) B.box(5.75, 9.7, 5.8, 12.3, y, y + 0.5, B.mat(0x212121, { metalness: 0.6 }), null, false);
      B.ovenGlow = B.plane(5.74, 1.2, 11, 2.2, 1.0, -Math.PI / 2, new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff7a1a, emissiveIntensity: 0.6, transparent: true, opacity: 0.55 }));
      B.act({ x: 5.15, z: 11, r: 0.85, label: 'Cuire une fournée de tartes aux pralines', act: (s) => cookJob(s, B, 'oven') });
      // Back counter: mixer, jars, sacks.
      B.box(-4, 13.3, 5.5, 13.95, 0, 0.9, steel, null);
      B.solid(-4, 13, 6, 14);
      const mixer = propGroup(B, 2.2, 0.9, 13.6, Math.PI, 0.2, (add) => {
        add(new THREE.BoxGeometry(0.2, 0.06, 0.32), pink, 0, 0.03, 0);
        add(new THREE.BoxGeometry(0.12, 0.36, 0.12), pink, 0, 0.21, 0.1);
        add(new THREE.BoxGeometry(0.14, 0.12, 0.34), pink, 0, 0.42, -0.02);
        add(new THREE.CylinderGeometry(0.1, 0.07, 0.16, 14), steel, 0, 0.14, -0.06);
      });
      B.group.add(mixer);
      const jars = [];
      for (let k = 0; k < 10; k++) jars.push({ x: -3.6 + k * 0.42, y: 1.75, z: 13.75, sx: 0.09, sy: 0.24, sz: 0.09, c: [0xe0559a, 0xd7a86e, 0xf5f5dc, 0x8d6e63, 0xffd54f][k % 5] });
      B.box(-4, 13.55, 1, 13.95, 1.6, 1.63, B.mat(0xffffff), null, false);
      inst(B, pastryGeos().cyl, jars.slice(0, 10).map((j, i) => ({ ...j, x: -3.6 + i * 0.47 })), { rough: 0.3 });
      B.act({ x: -1.5, z: 10.45, r: 0.7, label: 'Lire le carnet de recettes de Tatie', act: (s) => {
        const i = s.game.missions.index;
        s.game.hud.toast(i < 2
          ? 'Carnet de Tatie, 1962 : « Pralines roses : amandes de Valence, sucre cuit au cuivre, une pointe de carmin. » Une page a été arrachée…'
          : 'La page volée chez Sucrerouge est collée dans le carnet : « … et le secret, c’est la vanille de Tatie ! » écrit-elle en rouge.');
      } });
      const book = propGroup(B, -1.5, 0.92, 11.3, 0.3, 0.02, (add) => { add(new THREE.BoxGeometry(0.3, 0.035, 0.22), B.mat(0x8e244d), 0, 0.017, 0); add(new THREE.BoxGeometry(0.28, 0.01, 0.2), cream, 0, 0.04, 0); });
      B.group.add(book);
      // Cooling trolley with tarts.
      B.box(-3.9, 9.1, -3.1, 9.9, 0, 1.8, steel, null, false);
      B.solid(-4, 9, -3, 10);
      const tarts = [];
      for (let lv = 0; lv < 5; lv++) for (let k = 0; k < 4; k++) tarts.push({ x: -3.75 + (k % 2) * 0.35, y: 0.3 + lv * 0.33, z: 9.3 + Math.floor(k / 2) * 0.35, sx: 0.12, sy: 0.03, sz: 0.12, c: lv % 2 ? 0xd9437a : 0xd8a565 });
      inst(B, pastryGeos().cyl, tarts, { rough: 0.5 });
      for (let lv = 0; lv < 5; lv++) B.box(-3.88, 9.12, -3.12, 9.88, 0.27 + lv * 0.33, 0.28 + lv * 0.33, steel, null, false);

      B.light(-1, 3.8, 0xfff0e6, 28);
      B.light(0, 11.4, 0xffffff, 26);
      B.light(-5.6, 2.9, 0xffd1dc, 14);
      void sys;
    },
  };
}

// ---- L'Arsenal du Rhône ---------------------------------------------------------------
function targetTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 192;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { c, t };
}

function drawTarget(T) {
  const c = T.c.getContext('2d'), w = T.c.width, h = T.c.height;
  c.fillStyle = '#f5f0e1'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#263238';
  c.beginPath(); c.arc(w / 2, 46, 26, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.moveTo(w / 2 - 50, h); c.lineTo(w / 2 - 44, 84); c.quadraticCurveTo(w / 2, 66, w / 2 + 44, 84); c.lineTo(w / 2 + 50, h); c.fill();
  c.strokeStyle = '#f5f0e1'; c.lineWidth = 2;
  for (const r of [10, 22, 34, 46]) { c.beginPath(); c.arc(w / 2, 118, r, 0, Math.PI * 2); c.stroke(); }
  c.fillStyle = '#e0559a'; c.beginPath(); c.arc(w / 2, 118, 6, 0, Math.PI * 2); c.fill();
  T.t.needsUpdate = true;
}

function hole(T, res) {
  const c = T.c.getContext('2d'), w = T.c.width;
  const r = res === 'parfait' ? rand.range(0, 8) : rand.range(14, 50), a = rand.range(0, Math.PI * 2);
  c.fillStyle = '#111'; c.beginPath(); c.arc(w / 2 + Math.cos(a) * r, 118 + Math.sin(a) * r, 3, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 1; c.beginPath(); c.arc(w / 2 + Math.cos(a) * r, 118 + Math.sin(a) * r, 5, 0, Math.PI * 2); c.stroke();
  T.t.needsUpdate = true;
}

function shootingRange(s, B, lane) {
  const g = s.game, L = B.lanes[lane];
  if (B.rangeOn) return;
  if (!s.buy(15, () => {})()) return;
  const back = onSeat(s, L.x, 9.45, 0);
  drawTarget(L.T);
  L.goal = 12.6;
  B.rangeOn = true;
  let score = 0;
  const shot = (i) => s.doMeter(`Tir ${i + 1}/5 : tirez quand le curseur est dans la zone`, 0.95 + i * 0.12, [0.46, 0.56], (res) => {
    g.audio.gunshot('pistol');
    g.cam.shake = 0.06;
    B.flashT = 0.06;
    B.muzzle.position.x = L.x + 0.1;
    const pts = res === 'parfait' ? 10 : rand.int(4, 7);
    score += pts;
    hole(L.T, res);
    if (i === 1) L.goal = 14.4;
    if (i < 4) { shot(i + 1); return; }
    B.rangeOn = false;
    L.goal = 15.2;
    back();
    const best = s.flags.rangeBest || 0;
    s.flags.rangeBest = Math.max(best, score);
    let msg = `Score : ${score} / 50${score > best && best ? ' (nouveau record !)' : ''}.`;
    if (score >= 45 && !s.flags.rangePrize) {
      s.flags.rangePrize = true;
      g.addMoney(150);
      g.player.giveWeapon('pistol', 24);
      msg += ' Marcel affiche votre cible au mur : « Tireur d’élite ! » Prime de 150 € et un Gone 9 avec deux chargeurs.';
    } else if (score >= 40) msg += ' Marcel : « Joli groupement. »';
    else msg += ' Marcel : « Respire, et presse la détente, ne la tire pas. »';
    g.hud.toast(msg);
  }, { anim: 'aim', heading: 0 });
  g.hud.toast('Marcel vous prête un Gone 9 et un casque antibruit. Cinq balles.');
  shot(0);
}

function arsenal() {
  return {
    id: 'arsenal', brand: 'arsenal', size: [14, 16], height: 3.8,
    street: { poi: 'armurerie', width: 7 },
    welcome: 'le comptoir de Marcel, les râteliers et, derrière la vitre, le stand de tir.',
    update(s, dt) {
      const B = s.current.B, g = s.game, pl = g.player;
      if (B.rangeOn) pl.h.gun.visible = true;
      for (const L of B.lanes) {
        L.z += Math.sign(L.goal - L.z) * Math.min(Math.abs(L.goal - L.z), dt * 2.2);
        L.carrier.position.z = L.z;
        L.carrier.rotation.y = Math.sin(s.time * 1.3 + L.x) * 0.05;
      }
      // The regular on lane 1 empties his magazine now and then.
      const n = s.npcs.find((q) => q.name === 'Un tireur');
      if (n && !n.ped.dead && n.state === 'post') {
        n.ped.h.gun.visible = true;
        B.npcShotT -= dt;
        if (B.npcShotT <= 0) {
          B.npcShotT = rand() < 0.3 ? 2.5 + rand() * 3 : 0.5 + rand() * 0.6;
          g.audio.gunshot('pistol', 0.6);
          hole(B.lanes[0].T, rand() < 0.4 ? 'parfait' : 'tôt');
          B.flashT = 0.05;
          B.muzzle.position.x = -2.9;
          if ((B.shots = (B.shots || 0) + 1) % 12 === 0) drawTarget(B.lanes[0].T);
        }
      }
      B.flashT -= dt;
      B.muzzle.material.opacity = B.flashT > 0 ? 0.9 : 0;
    },
    build(B) {
      const { W, D, H } = B;
      B.shell({ floor: tileTexture('#3b3f45', '#33373c', 4, 'rgba(0,0,0,0.3)'), floorTile: 3, wall: 0xd9d4c7, frame: 0x263238, ceiling: 0x2a2d31 });
      const dark = B.mat(0x263238, { roughness: 0.6 }), steel = B.mat(0x5f6a72, { metalness: 0.6, roughness: 0.4 });
      const wood = B.mat(0x6d4c41, { roughness: 0.55 }), felt = B.mat(0x7f1d1d, { roughness: 1 });
      // Green lower walls in the shop.
      for (const sx of [-1, 1]) B.box(sx * W / 2 - (sx > 0 ? 0.05 : 0), 0, sx * W / 2 + (sx > 0 ? 0 : 0.05), 8, 0, 1.2, B.mat(0x2e4636, { roughness: 0.6 }), null, false);

      // -- Display counter with pistols on red felt, Marcel behind it.
      B.box(-3, 4.05, 3, 4.9, 0, 0.95, wood, null);
      B.box(-2.95, 4.1, 2.95, 4.85, 0.95, 0.97, felt, null, false);
      B.box(-3, 4.05, 3, 4.9, 1.12, 1.14, glass(0.3), null, false);
      B.plane(0, 1.05, 4.04, 6, 0.18, 0, glass(0.25));
      B.solid(-3, 4, 3, 5);
      const metal = B.mat(0x1c1d20, { metalness: 0.75, roughness: 0.3 }), grip = B.mat(0x4e342e, { roughness: 0.6 });
      for (let k = 0; k < 7; k++) {
        const gun = gunShape(k % 3 === 2 ? 'smg' : 'pistol', metal, grip);
        gun.rotation.x = -Math.PI / 2; gun.rotation.z = 0.3 * (k % 2 ? 1 : -1);
        gun.position.set(-2.5 + k * 0.82, 1.0, 4.45);
        B.group.add(gun);
      }
      for (let k = 0; k < 7; k++) B.plane(-2.5 + k * 0.82, 0.976, 4.7, 0.18, 0.08, 0, B.mat(0xfafafa)).rotation.x = -Math.PI / 2;
      const till = B.till({ x: 2.3, z: 4.45, cash: [250, 700] });
      B.npc('cashier', 0, 5.75, Math.PI, { name: 'Marcel', till, outfit: { hairStyle: 'bald', beard: true, top: 0x5d4037, jacket: 0x33691e, bottom: 0x3e2723, legs: 'pants', hat: null, bag: null, build: 1.1 } });
      B.npc('guard', -5.2, 5.6, Math.PI / 2, { name: 'Kevin, le fils de Marcel', outfit: { top: 0x212121, bottom: 0x212121, jacket: null, hat: 0x33691e } });
      B.act({ x: 0, z: 3.3, r: 1.0, label: 'Marcel : armes, munitions, gilets', act: (s) => s.game.pickups.openShop('armurerie') });

      // -- Long guns on the left wall, ammo shelves on the right.
      B.plane(-W / 2 + 0.04, 2.0, 4.2, 4.6, 1.3, Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(256, 72, (c, w, h) => { c.fillStyle = '#4e342e'; c.fillRect(0, 0, w, h); c.strokeStyle = '#3e2723'; for (let y = 6; y < h; y += 9) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } }), roughness: 0.7 }));
      for (let k = 0; k < 6; k++) {
        const gun = gunShape('shotgun', metal, k % 2 ? grip : B.mat(0x3e2723));
        gun.scale.setScalar(1.25);
        gun.rotation.set(0, Math.PI / 2, 1.35);
        gun.position.set(-6.88, 1.95, 2.4 + k * 0.72);
        B.group.add(gun);
      }
      B.plane(-W / 2 + 0.05, 2.95, 4.2, 4.0, 0.4, Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(512, 52, (c, w, h) => { c.fillStyle = '#1b1b1b'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffc107'; c.font = 'bold 26px Helvetica, Arial, sans-serif'; c.textAlign = 'center'; c.fillText('TIR SPORTIF · CHASSE · COLLECTION', w / 2, 35); }) }));
      B.act({ x: -6.0, z: 3.6, r: 0.8, label: 'Regarder le râtelier', act: (s) => s.game.hud.toast('Des fusils de collection aux noms lyonnais : le « Gnafron 12 », la « Croix-Rousse 1890 »… Tous enchaînés. Marcel vous surveille.') });
      shelf(B, 6, 1.2, 7, 6.4, 2.2, ['#33691e', '#b71c1c', '#f9a825', '#263238', '#795548'], 77, 0x37474f);
      mannequin(B, 5.0, 1.5, -Math.PI / 4, { top: 0x37474f, jacket: 0x556b2f, bottom: 0x263238, hat: 0x1b1b1b });
      B.solid(4, 1, 6, 2);
      B.plane(W / 2 - 0.04, 1.6, 7.3, 1.0, 0.72, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(140, 100, (c, w, h) => {
        c.fillStyle = '#fff8e1'; c.fillRect(0, 0, w, h); c.fillStyle = '#b71c1c'; c.fillRect(0, 0, w, 20);
        c.fillStyle = '#fff'; c.font = 'bold 13px sans-serif'; c.fillText('RÈGLEMENT DU STAND', 8, 15);
        c.fillStyle = '#222'; c.font = '10px sans-serif';
        ['1. Canon toujours vers les cibles', '2. Casque antibruit obligatoire', '3. Pas de tir sur Marcel', '4. Une praline = un sourire'].forEach((l, i) => c.fillText(l, 8, 38 + i * 15));
      }) }));
      // Gunsmith's bench (back left).
      B.box(-6.95, 6.8, -5.05, 7.9, 0.85, 0.92, wood, null);
      for (const x of [-6.8, -5.2]) B.box(x - 0.04, 6.85, x + 0.04, 7.85, 0, 0.85, steel, null, false);
      B.solid(-7, 7, -5, 8);
      B.box(-5.6, 7.1, -5.3, 7.35, 0.92, 1.08, B.mat(0x1565c0, { metalness: 0.5 }), null, false); // vice
      const parts = [];
      for (let k = 0; k < 6; k++) parts.push({ x: -6.6 + k * 0.17, y: 0.94, z: 7.45 + (k % 2) * 0.12, sx: 0.12 - (k % 3) * 0.03, sy: 0.02, sz: 0.03, c: 0x1c1d20 });
      inst(B, pastryGeos().box, parts, { metal: 0.8, rough: 0.3 });
      B.act({ x: -4.5, z: 7.4, r: 0.8, label: 'Nettoyer votre arme à l’établi', act: (s) => {
        const g = s.game, pl = g.player, w = pl.weapon;
        if (!pl.hasWeapon(w) || w === 'fists') { g.hud.toast('Marcel : « Tu nettoies quoi, tes poings ? Sors une arme. »'); return; }
        if (WEAPONS[w].throw) { g.hud.toast('Marcel : « Ça, ça ne se nettoie pas. Range-moi ça tout doucement. »'); return; }
        if (s.flags.cleanAt && g.time - s.flags.cleanAt < 180) { g.hud.toast('Elle brille déjà comme un sou neuf.'); return; }
        s.doAction('Démontage, écouvillon, huile…', 4, () => { s.flags.cleanAt = g.time; pl.ammo[w].reserve += WEAPONS[w].clip; g.hud.toast(`Arme nettoyée. Marcel, bon prince, vous offre un chargeur (${WEAPONS[w].name}).`); }, { anim: 'work', heading: -Math.PI / 2 });
      } });
      for (const [x, z] of [[-3.5, 2.2], [3.5, 2.6], [-1, 1.8], [4.5, 6.8]]) B.spot(x, z);
      B.npc('customer', 3.5, 2.6, 0.3);

      // -- Partition: low wall, glass, door to the range.
      B.box(-W / 2, 8.35, 5, 8.65, 0, 1.05, dark, null, false);
      B.box(-W / 2, 8.35, 5, 8.65, 2.55, H, dark, null, false);
      B.plane(-1, 1.8, 8.5, 12, 1.5, 0, glass(0.18));
      B.box(6.6, 8.35, W / 2, 8.65, 0, H, dark, null, false);
      B.box(5, 8.35, 6.6, 8.65, 2.3, H, dark, null, false);
      B.solid(-7, 8, 5, 9); B.solid(6.6, 8, 7, 9);
      B.plane(5.8, 2.45, 8.33, 1.4, 0.2, Math.PI, new THREE.MeshStandardMaterial({ map: canvasTex(128, 20, (c, w, h) => { c.fillStyle = '#b71c1c'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 13px sans-serif'; c.textAlign = 'center'; c.fillText('STAND DE TIR', w / 2, 15); }) }));

      // -- The range: booths, lanes, targets on carriers, backstop, baffles.
      hplane(B, 0, 0.004, 12.5, W, 7, B.mat(0x2b2b2b, { roughness: 0.95 }));
      B.box(-W / 2, 10.0, W / 2, 10.45, 0, 1.0, wood, null);
      B.solid(-7, 10, 7, 11);
      for (const x of [-4.5, -1.5, 1.5, 4.5]) B.box(x - 0.04, 9.7, x + 0.04, 10.45, 0, 2.2, B.mat(0x8d8d8d, { roughness: 0.8 }), null, false);
      B.box(-W / 2, 15.4, W / 2, D, 0, H, B.mat(0x1a1a1a, { roughness: 1 }), null, false);
      const berm = new THREE.Mesh(new THREE.BoxGeometry(W, 1.2, 1.4), B.mat(0xc2a477, { roughness: 1 }));
      berm.position.set(0, 0.3, 15.3); berm.rotation.x = -0.5; B.group.add(berm);
      for (let z = 11; z < 15; z += 1.1) {
        const baffle = new THREE.Mesh(new THREE.BoxGeometry(W, 0.6, 0.06), B.mat(0x3a3f45, { roughness: 0.9 }));
        baffle.position.set(0, H - 0.4, z); baffle.rotation.x = 0.5; B.group.add(baffle);
      }
      B.lanes = [];
      for (const [i, x] of [[0, -3], [1, 0], [2, 3]]) {
        B.box(x - 0.01, 10.4, x + 0.01, 15.4, H - 0.6, H - 0.56, steel, null, false);
        const carrier = new THREE.Group();
        const T = targetTexture();
        drawTarget(T);
        const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.9), new THREE.MeshStandardMaterial({ map: T.t, emissive: 0xffffff, emissiveMap: T.t, emissiveIntensity: 0.35, side: THREE.DoubleSide }));
        paper.rotation.y = Math.PI;
        paper.position.y = 1.5;
        carrier.add(paper);
        const clip = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.04, 0.04), steel);
        clip.position.y = 1.97; carrier.add(clip);
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, H - 2.6, 4), steel);
        wire.position.y = 2 + (H - 2.6) / 2; carrier.add(wire);
        carrier.position.set(x, 0, 15.2);
        B.group.add(carrier);
        B.lanes.push({ x, T, carrier, z: 15.2, goal: 15.2 });
        // Ear defenders on a hook, a lane number.
        const muff = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 8, 16, Math.PI), B.mat(0xffc107, { roughness: 0.5 }));
        muff.position.set(x + 1.2, 1.7, 9.75); B.group.add(muff);
        B.plane(x, 2.35, 9.72, 0.3, 0.3, Math.PI, new THREE.MeshStandardMaterial({ map: canvasTex(32, 32, (c, w, h) => { c.fillStyle = '#ffc107'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.font = 'bold 24px sans-serif'; c.textAlign = 'center'; c.fillText(String(i + 1), w / 2, 25); }) }));
        if (i > 0) B.act({ x, z: 9.4, r: 0.65, label: `Stand de tir, couloir ${i + 1} : cinq balles (15 €)`, act: (s) => shootingRange(s, B, i) });
      }
      B.muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true, opacity: 0 }));
      B.muzzle.position.set(-3, 1.45, 10.1); B.group.add(B.muzzle);
      B.npcShotT = 2; B.flashT = 0; B.rangeOn = false;
      B.npc('cook', -3, 9.45, 0, { name: 'Un tireur', anim: 'aim', outfit: { top: 0x455a64, jacket: 0x263238, hat: 0x1b1b1b, bag: null } });

      B.light(0, 3.5, 0xfff4e0, 30);
      B.light(0, 12.5, 0xe8f0ff, 30);
      B.light(-5.5, 6.5, 0xffe0b2, 14);
    },
  };
}

export const LIEUX = [planque(), patisserie(), arsenal()];

export { wrapped, concreteTexture, brickTexture, stripes, neonTexture, drawNews, headline, gunShape, edison };
