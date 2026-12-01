// Neighbourhood shops behind ordinary street doors: a bakery with its
// bakehouse, a pharmacy with a back room, a bar-tabac with horse racing on
// the TV, and a gym. Like the bouchon, each interior is shared by several
// doors in the city. Layout in local metres: x across, z from the door in.

import * as THREE from 'three';
import { tileTexture } from '../world/brands.js';
import { rand } from '../util.js';
import { canvasTex, textBoard, pendant } from './homeDefs.js';
import { table, chair, shelf, toilets, propGroup, revealPralines } from './interiorDefs.js';

// ---- Small helpers ------------------------------------------------------------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

// Many small identical things (pastries, packs, boxes) in one draw call.
// items: { x, y, z, rx, ry, rz, sx, sy, sz, c }
function inst(B, geo, items, opts = {}) {
  const mat = opts.mat || new THREE.MeshStandardMaterial({ roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0, emissive: opts.emissive ?? 0x000000 });
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  items.forEach((it, i) => {
    _e.set(it.rx || 0, it.ry || 0, it.rz || 0);
    _m.compose(_p.set(it.x, it.y, it.z), _q.setFromEuler(_e), _s.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1));
    im.setMatrixAt(i, _m);
    im.setColorAt(i, _c.set(it.c ?? 0xffffff));
  });
  im.count = items.length;
  im.castShadow = opts.cast !== false;
  im.receiveShadow = true;
  B.group.add(im);
  return im;
}

function hplane(B, x, y, z, w, d, mat) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  m.receiveShadow = true;
  B.group.add(m);
  return m;
}

function glowMat(t, k = 0.8) {
  return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: k, roughness: 0.4 });
}

function repeatTex(t, rx, ry) {
  const c = t.clone();
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

function glass(opacity = 0.2) {
  return new THREE.MeshStandardMaterial({ color: 0xd8eef5, roughness: 0.04, metalness: 0.1, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
}

// White bevelled "metro" wall tiles.
function metroTiles() {
  const t = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#cfc9bf'; c.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) {
      for (let k = -1; k < 5; k++) {
        const x = k * 64 + (r % 2) * 32, y = r * 32;
        const gr = c.createLinearGradient(0, y, 0, y + 30);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#e9e5dc');
        c.fillStyle = gr; c.fillRect(x + 2, y + 2, 60, 28);
      }
    }
  });
  return t;
}

// A shop menu: pay, then eat or drink on the spot.
function menu(s, title, sub, items, who) {
  const g = s.game;
  g.hud.shop(title, sub, items.map((m) => ({
    label: m.label, price: m.price,
    action: () => {
      if (g.money < m.price) { g.hud.toast(who ? `${who} : « Il vous manque des sous. »` : 'Pas assez d’argent.'); g.audio.fail(); return false; }
      g.addMoney(-m.price); g.audio.cash(); g.hud.closeShop();
      s.flags.receipt = true;
      if (m.act) m.act(s, m);
      else consume(s, m);
      return true;
    },
  })));
}

function consume(s, m) {
  const g = s.game;
  if (!m.heal && !m.stamina && !m.drunk && !m.sober && !m.dur) { g.hud.toast(m.msg || `${m.label} : merci !`); return; }
  s.doAction(m.drink ? 'Vous buvez…' : 'Vous mangez…', m.dur || (m.drink ? 1.8 : 2.6), () => {
    if (m.heal) s.heal(m.heal);
    if (m.stamina) g.player.stamina = 1;
    if (m.drunk) g.cam.drunk = Math.max(g.cam.drunk || 0, m.drunk);
    if (m.sober) g.cam.drunk = 0;
    g.hud.toast(m.msg || `${m.label} : un régal${m.heal ? ` (+${m.heal} santé)` : ''}.`);
  }, { sound: () => (m.drink ? g.audio.gulp() : g.audio.pickup()) });
}

// Put the player on a machine for an exercise, back on the floor afterwards.
function onMachine(s, lx, lz, heading) {
  const pl = s.game.player, B = s.current.B;
  const back = { x: pl.x, z: pl.z };
  pl.x = B.ox + lx; pl.z = B.oz + lz; pl.heading = heading;
  return () => { pl.x = back.x; pl.z = back.z; };
}

// ---- Bakery -------------------------------------------------------------------
const BAKERY_MENU = [
  { label: 'Baguette tradition', price: 1, heal: 6, msg: 'Le quignon est mangé avant même de sortir. Tradition respectée (+6 santé).' },
  { label: 'Croissant au beurre', price: 1, heal: 8 },
  { label: 'Pain au chocolat', price: 2, heal: 9, msg: 'Un pain au chocolat (ici, personne ne dit chocolatine) : +9 santé.' },
  { label: 'Éclair au café', price: 3, heal: 12 },
  { label: 'Tarte aux pralines', price: 5, heal: 25, stamina: true },
  { label: 'Brioche aux pralines', price: 7, heal: 35, stamina: true, msg: 'La brioche aux pralines, encore tiède : le bonheur lyonnais (+35 santé).' },
  { label: 'Sandwich jambon-beurre', price: 5, heal: 30 },
  { label: 'Petit café', price: 2, stamina: true, drink: true, msg: 'Un petit café serré. Vous voilà d’attaque.' },
];

let PASTRY = null;
function pastryGeos() {
  if (PASTRY) return PASTRY;
  const croissant = new THREE.TorusGeometry(0.045, 0.022, 6, 10, Math.PI * 1.25);
  croissant.rotateX(Math.PI / 2);
  const eclair = new THREE.CapsuleGeometry(0.017, 0.09, 3, 8);
  eclair.rotateZ(Math.PI / 2);
  const baguette = new THREE.CapsuleGeometry(0.03, 0.56, 4, 8);
  PASTRY = {
    croissant, eclair, baguette,
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
    ball: new THREE.SphereGeometry(1, 12, 8),
  };
  return PASTRY;
}

// A tray of 4 x 2 pastries of one kind in the display case.
function pastryTray(lists, kind, cx, y, cz) {
  const R = rand;
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 2; row++) {
      const x = cx - 0.3 + col * 0.2 + R.range(-0.015, 0.015), z = cz - 0.08 + row * 0.16;
      const ry = R.range(-0.3, 0.3);
      switch (kind) {
        case 'croissant': lists.croissant.push({ x, y: y + 0.02, z, ry: ry + Math.PI / 2, c: 0xd18f3f }); break;
        case 'pac': lists.box.push({ x, y: y + 0.02, z, ry, sx: 0.1, sy: 0.035, sz: 0.065, c: 0xc98a42 }); break;
        case 'eclairC': case 'eclairP': case 'eclairK':
          lists.eclair.push({ x, y: y + 0.018, z, ry: ry * 0.3, c: 0xc99556 });
          lists.box.push({ x, y: y + 0.033, z, ry: ry * 0.3, sx: 0.1, sy: 0.008, sz: 0.026, c: kind === 'eclairC' ? 0x3d2214 : kind === 'eclairP' ? 0xe58fb4 : 0x8a5a33 });
          break;
        case 'tartP': case 'tartF': case 'tartL': case 'tartC':
          lists.cyl.push({ x, y: y + 0.013, z, sx: 0.048, sy: 0.026, sz: 0.048, c: 0xd8a565 });
          lists.cyl.push({ x, y: y + 0.028, z, sx: 0.041, sy: 0.008, sz: 0.041, c: { tartP: 0xd9437a, tartF: 0xb3122e, tartL: 0xf2d64b, tartC: 0x3b2314 }[kind] });
          break;
        case 'mac': lists.cyl.push({ x, y: y + 0.012, z, sx: 0.022, sy: 0.022, sz: 0.022, c: rand.pick([0xf8bbd0, 0xc5e1a5, 0xfff59d, 0xb39ddb, 0x8d6e63, 0xffcc80]) }); break;
        case 'reli':
          lists.ball.push({ x, y: y + 0.03, z, sx: 0.034, sy: 0.03, sz: 0.034, c: 0x6d4c41 });
          lists.ball.push({ x, y: y + 0.075, z, sx: 0.02, sy: 0.018, sz: 0.02, c: 0x6d4c41 });
          break;
        case 'flan': lists.box.push({ x, y: y + 0.024, z, ry, sx: 0.085, sy: 0.045, sz: 0.085, c: 0xf0c75e }); break;
        case 'mille': lists.box.push({ x, y: y + 0.025, z, ry, sx: 0.1, sy: 0.05, sz: 0.05, c: 0xf3ead7 }); break;
        case 'brioche': lists.ball.push({ x, y: y + 0.035, z, sx: 0.05, sy: 0.04, sz: 0.05, c: row ? 0xc06a2b : 0xd9437a }); break;
        case 'chausson': lists.box.push({ x, y: y + 0.02, z, ry, rz: 0.1, sx: 0.11, sy: 0.03, sz: 0.07, c: 0xdca055 }); break;
        default: break;
      }
    }
  }
}

function flourSack(B, x, y, z, rot) {
  const t = canvasTex(128, 160, (c, w, h) => {
    c.fillStyle = '#efe6d2'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,0.06)'; for (let k = 0; k < h; k += 6) c.fillRect(0, k, w, 2);
    c.fillStyle = '#1e5aa8'; c.font = 'bold 22px Georgia, serif'; c.textAlign = 'center';
    c.fillText('FARINE', w / 2, 62); c.font = 'bold 30px Georgia, serif'; c.fillText('T65', w / 2, 98);
    c.font = '14px Georgia, serif'; c.fillText('Moulin du Rhône', w / 2, 124);
  });
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 1 });
  return B.prop(propGroup(B, x, y, z, rot, 0.13, (add) => {
    add(new THREE.BoxGeometry(0.46, 0.26, 0.7), mat, 0, 0.13, 0);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.44, 10), mat, 0, 0.14, 0.33, 0).rotation.z = Math.PI / 2;
  }), { half: [0.23, 0.13, 0.38], mass: 25, name: 'un sac de farine (25 kg)', color: 0xefe6d2, data: { hp: 12 },
    use: { label: 'Ouvrir le sac de farine', cond: (ps, p) => !p.data.open, act: (s, p) => {
      p.data.open = true;
      flourPuff(s.game, p.obj.getWorldPosition(new THREE.Vector3()));
      s.game.hud.toast('Pouf ! Un nuage de farine. Vous voilà enfariné de la tête aux pieds.');
    } },
    onBreak: (ps, p, wp) => { flourPuff(ps.game, wp); ps.game.hud.toast('Le sac éclate : la boulangerie disparaît dans un nuage blanc !'); } });
}

function flourPuff(g, pos) {
  for (let k = 0; k < 7; k++) g.effects.smoke(new THREE.Vector3(pos.x + rand.range(-0.3, 0.3), pos.y + rand.range(0, 0.4), pos.z + rand.range(-0.3, 0.3)), 0.96, 1.1);
  g.audio.noiseBurst(0.6, 900, 0.2);
}

function bakeJob(s, B) {
  const g = s.game;
  if (s.flags.bakeAt && g.time - s.flags.bakeAt < 120) { g.hud.toast('Gégé, le boulanger : « La fournée cuit, reviens dans un moment ! »'); return; }
  let good = 0;
  const steps = [
    ['Pétrir la pâte : appuyez quand elle est souple', 0.75, [0.5, 0.66]],
    ['Façonner les baguettes : un geste net', 0.95, [0.56, 0.68]],
    ['Enfourner pile au bon moment', 1.15, [0.62, 0.72]],
  ];
  const step = (i) => s.doMeter(steps[i][0], steps[i][1], steps[i][2], (res) => {
    if (res === 'parfait') { good++; g.audio.beep(); } else g.audio.click();
    if (i === 2) B.ovenFlash = 2.5;
    if (i < 2) { step(i + 1); return; }
    s.flags.bakeAt = g.time;
    if (good === 0) {
      g.hud.toast('Les baguettes ressortent carbonisées. Gégé : « On n’en parle plus. »');
      flourPuff(g, new THREE.Vector3(B.ox - 3.5, 1.2, B.oz + 10.9));
      return;
    }
    const pay = 6 + good * 4;
    g.addMoney(pay); g.audio.cash();
    s.heal(8);
    g.hud.toast(`${good === 3 ? 'Une fournée parfaite !' : 'Pas mal du tout.'} Gégé vous paie ${pay} € et vous offre un croissant chaud (+8 santé).`);
  }, { heading: 0 });
  step(0);
}

function boulangerie() {
  return {
    id: 'boulange', brand: 'boulange', size: [14, 12], height: 3.3, generic: 'boulange',
    welcome: 'Odeur de pain chaud, vitrine de pâtisseries et le fournil qui ronronne au fond.',
    update(s, dt) {
      const B = s.current.B;
      if (B.mixer) B.mixer.rotation.y += dt * (B.mixT > 0 ? 7 : 0);
      B.mixT = Math.max(0, (B.mixT || 0) - dt);
      B.ovenFlash = Math.max(0, (B.ovenFlash || 0) - dt);
      if (B.ovenMat) B.ovenMat.emissiveIntensity = 0.55 + Math.sin(s.time * 5) * 0.05 + B.ovenFlash * 0.4;
    },
    build(B) {
      B.shell({ floor: tileTexture('#eadfc8', '#d8c6a2', 8), floorTile: 2, wall: 0xf4e9d2, frame: 0x5d4037, panels: false, ceiling: 0xf6efe2 });
      const G = pastryGeos();
      const wood = B.mat(0x7a4b2a, { roughness: 0.5 }), dark = B.mat(0x2a2a2a, { roughness: 0.4 });
      const steel = B.mat(0xc9ced3, { metalness: 0.85, roughness: 0.28 }), wicker = B.mat(0xb07a3c, { roughness: 0.95 });
      // Wainscot on the side walls of the shop.
      const wains = B.mat(0x8d5b34, { roughness: 0.55 });
      B.box(-7, 0.3, -6.96, 8, 0, 1.05, wains, null, false);
      B.box(6.96, 0.3, 7, 8, 0, 1.05, wains, null, false);
      for (const x of [-6.95, 6.95]) B.box(x - 0.02, 0.3, x + 0.02, 8, 1.05, 1.09, B.mat(0x5d3a1f), null, false);
      // The wall between the shop and the bakehouse, white tiles behind the counter.
      B.wallX(8, -7, 7, B.mat(0xf4e9d2, { roughness: 0.85 }), [[4, 6]]);
      const tiles = metroTiles();
      B.plane(-1.5, 1.25, 8.38, 11, 2.5, Math.PI, new THREE.MeshStandardMaterial({ map: repeatTex(tiles, 11 / 1.1, 2.5 / 0.55), roughness: 0.25 }));
      B.plane(6.5, 1.25, 8.38, 1, 2.5, Math.PI, new THREE.MeshStandardMaterial({ map: repeatTex(tiles, 1 / 1.1, 2.5 / 0.55), roughness: 0.25 }));
      // The display counter: a wooden base and a glass case full of pastries.
      B.box(-6, 5, 3, 6, 0, 0.92, wood, 'obst');
      B.box(-6.02, 4.97, 3.02, 5.0, 0.06, 0.86, B.mat(0x6d4126, { roughness: 0.35 }), null, false);
      for (let x = -5.5; x < 3; x += 1.5) B.box(x - 0.02, 4.955, x + 0.02, 4.97, 0.1, 0.82, B.mat(0xc8a165, { metalness: 0.6, roughness: 0.3 }), null, false);
      B.box(-6, 5.62, 3, 6, 0.92, 1.0, B.mat(0xe8e2d6, { roughness: 0.3 }), null, false);
      hplane(B, -1.5, 0.925, 5.32, 9, 0.6, B.mat(0xf7f3ea, { roughness: 0.3 }));
      const gl = glass(0.16);
      const front = B.plane(-1.5, 1.17, 5.08, 9, 0.52, 0, gl);
      front.rotation.x = -0.3;
      hplane(B, -1.5, 1.42, 5.33, 9, 0.5, gl);
      B.plane(-6, 1.17, 5.32, 0.5, 0.5, Math.PI / 2, gl);
      B.plane(3, 1.17, 5.32, 0.5, 0.5, -Math.PI / 2, gl);
      hplane(B, -1.5, 1.165, 5.47, 9, 0.24, gl);
      // Cool light under the glass top.
      B.box(-6, 5.52, 3, 5.56, 1.395, 1.41, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 0.55 }), null, false);
      // Pastries, two tiers of trays.
      const lists = { croissant: [], eclair: [], box: [], cyl: [], ball: [] };
      const trays = [];
      const lower = ['croissant', 'pac', 'chausson', 'brioche', 'tartP', 'tartF', 'tartL', 'flan', 'mille', 'reli'];
      const upper = ['eclairC', 'eclairP', 'eclairK', 'mac', 'tartC', 'mac', 'tartP', 'reli', 'flan', 'croissant'];
      lower.forEach((k, i) => { const cx = -5.55 + i * 0.86; trays.push({ x: cx, y: 0.94, z: 5.3, sx: 0.8, sy: 0.012, sz: 0.38, c: 0x2b2b2b }); pastryTray(lists, k, cx, 0.946, 5.3); });
      upper.forEach((k, i) => { const cx = -5.55 + i * 0.86; trays.push({ x: cx, y: 1.17, z: 5.47, sx: 0.8, sy: 0.008, sz: 0.22, c: 0xf5f5f5 }); pastryTray(lists, k, cx, 1.175, 5.47); });
      inst(B, G.box, trays, { rough: 0.4 });
      inst(B, G.croissant, lists.croissant, { rough: 0.55 });
      inst(B, G.eclair, lists.eclair, { rough: 0.5 });
      inst(B, G.box, lists.box, { rough: 0.5 });
      inst(B, G.cyl, lists.cyl, { rough: 0.45 });
      inst(B, G.ball, lists.ball, { rough: 0.5 });
      // Price tags in front of each tray.
      const tags = [];
      for (let i = 0; i < 10; i++) tags.push({ x: -5.55 + i * 0.86, y: 0.98, z: 5.1, rx: -0.4, sx: 0.08, sy: 0.04, sz: 0.004, c: 0xffffff });
      inst(B, G.box, tags, { cast: false });
      // On the back strip of the counter: till, card terminal, bread bags, slicer.
      const till = B.till({ x: 0.3, z: 5.8, cash: [80, 240] });
      B.box(0.05, 5.65, 0.55, 5.95, 1.0, 1.12, dark);
      B.box(0.1, 5.7, 0.5, 5.72, 1.12, 1.38, B.mat(0x111111, { emissive: 0x16324a, emissiveIntensity: 0.8 }), null, false);
      B.box(0.75, 5.7, 0.85, 5.86, 1.0, 1.04, dark, null, false);
      for (let k = 0; k < 6; k++) B.box(-5.95 + k * 0.012, 5.66, -5.6 + k * 0.012, 5.96, 1.0 + k * 0.012, 1.01 + k * 0.012, B.mat(k % 2 ? 0xf3ead7 : 0xe9dcc3, { roughness: 0.95 }), null, false);
      B.box(1.9, 5.65, 2.6, 5.98, 1.0, 1.2, steel, null, false);
      const blade = B.cyl(2.25, 5.81, 0.14, 1.2, 1.22, B.mat(0xe0e0e0, { metalness: 0.9, roughness: 0.2 }), null, 20);
      blade.rotation.x = Math.PI / 2;
      // Free tasting: a basket of chouquettes.
      B.prop(propGroup(B, -4.6, 1.0, 5.8, 0, 0.05, (add) => {
        add(new THREE.CylinderGeometry(0.15, 0.11, 0.08, 14), wicker, 0, 0.04, 0);
        for (let k = 0; k < 9; k++) add(new THREE.SphereGeometry(0.03, 8, 6), B.mat(0xd9a05b, { roughness: 0.7 }), rand.range(-0.08, 0.08), 0.085 + rand() * 0.02, rand.range(-0.08, 0.08));
      }), { half: [0.15, 0.05, 0.15], mass: 0.4, name: 'la corbeille de chouquettes', color: 0xd9a05b, data: { n: 0 },
        use: { label: 'Goûter une chouquette', act: (s, p) => {
          p.data.n++;
          if (p.data.n > 3) { s.game.hud.toast('Martine : « Ce n’est pas un buffet, jeune homme ! »'); return; }
          s.heal(2, 'Une chouquette, sucre perlé qui croque. Gratuit (+2 santé).');
        } } });
      // Tip jar.
      B.prop(propGroup(B, 1.15, 1.0, 5.82, 0, 0.07, (add) => {
        add(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 14), glass(0.35), 0, 0.07, 0);
        for (let k = 0; k < 7; k++) add(new THREE.CylinderGeometry(0.012, 0.012, 0.003, 8), B.mat(0xd4af37, { metalness: 0.9, roughness: 0.3 }), rand.range(-0.03, 0.03), 0.01 + k * 0.004, rand.range(-0.03, 0.03));
      }), { half: [0.06, 0.07, 0.06], mass: 0.6, name: 'le pot à pourboires', fragile: true, color: 0xd6eaf8, data: { coins: rand.int(3, 9) },
        use: { label: (ps, p) => (p.data.coins > 0 ? 'Piquer les pourboires' : 'Laisser 1 € de pourboire'), act: (s, p) => {
          const g = s.game;
          if (p.data.coins > 0) {
            const n = p.data.coins; p.data.coins = 0;
            if (s.watched()) { g.hud.toast('Martine : « Hé ! C’est pour l’apprenti, ça ! »'); s.alarm(1, 'vol'); g.police.setWanted(Math.max(g.police.wanted, 1), s.current.door.x, s.current.door.z); }
            g.addMoney(n); g.audio.cash(); g.hud.toast(`${n} € de pourboires dans la poche. Pas très glorieux.`);
          } else if (g.money >= 1) { g.addMoney(-1); g.audio.cash(); g.hud.toast('Martine : « Merci, c’est gentil ! »'); }
        } } });
      // Bread rack along the back wall: baskets of baguettes and loaves.
      B.box(-6, 7.6, 3.5, 8.35, 0, 0.12, wood, 'obst');
      for (const x of [-6, -3.6, -1.2, 1.2, 3.45]) B.box(x, 7.65, x + 0.05, 8.33, 0, 2.3, wood, null, false);
      const breads = [], boules = [];
      for (let lv = 0; lv < 3; lv++) {
        const y = 0.55 + lv * 0.62;
        B.box(-6, 7.6, 3.5, 8.35, y - 0.04, y, wood, null, false);
        B.box(-6, 7.6, 3.5, 7.64, y, y + 0.12, wood, null, false);
        for (let x = -5.85; x < 3.35; x += lv === 1 ? 0.16 : 0.32) {
          if (lv === 1) breads.push({ x, y: y + 0.1, z: 7.98, rx: Math.PI / 2 - 0.12, ry: rand.range(-0.1, 0.1), c: rand.pick([0xcf9550, 0xc48945, 0xd9a35e]) });
          else boules.push({ x: x + 0.1, y: y + 0.07, z: 7.95 + rand.range(-0.1, 0.1), sx: 0.13, sy: 0.08, sz: 0.11, ry: rand() * 3, c: lv ? rand.pick([0xb57a3e, 0x9b6431, 0xc98d4c]) : rand.pick([0xa0682f, 0x8a5a2a, 0xc99252]) });
        }
      }
      inst(B, G.baguette, breads, { rough: 0.7 });
      inst(B, G.ball, boules, { rough: 0.8 });
      // Upright baguettes in baskets on the stand by the till (they can be taken).
      B.box(4, 5, 6.6, 5.8, 0, 0.75, wood, 'obst');
      for (const x of [4.6, 5.9]) {
        B.cyl(x, 5.4, 0.26, 0.75, 1.05, wicker, null, 14);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          B.prop(propGroup(B, x + Math.cos(a) * 0.13, 0.8, 5.4 + Math.sin(a) * 0.13, 0, 0.32, (add) => {
            add(G.baguette, B.mat(0xcf9550, { roughness: 0.75 }), 0, 0.32, 0);
            add(new THREE.CylinderGeometry(0.034, 0.034, 0.22, 8, 1, true), B.mat(0xf5efe2, { roughness: 1, side: THREE.DoubleSide }), 0, 0.12, 0);
          }), { half: [0.035, 0.32, 0.035], mass: 0.25, name: 'une baguette', color: 0xcf9550,
            use: { label: 'Croquer le quignon', cond: (ps, p) => !p.data.bitten, act: (s, p) => {
              p.data.bitten = true;
              if (s.watched() && s.game.money >= 1) { s.game.addMoney(-1); s.game.audio.cash(); s.game.hud.toast('Martine : « Elle vous plaît ? Je vous la compte, 1 €. »'); }
              else s.heal(4, 'Le quignon croustillant, le meilleur morceau (+4 santé).');
            } } });
        }
      }
      // Menu chalkboard above the rack, diploma, a little tasting table.
      B.plane(-1.2, 2.75, 8.36, 3.4, 0.95, Math.PI, new THREE.MeshStandardMaterial({ map: textBoard(BAKERY_MENU.map((m) => `${m.label.slice(0, 28)}  ${m.price} €`), { w: 640, h: 380, bg: '#22302a', fg: '#f6f1e3', title: 'NOS DOUCEURS', titleColor: '#ffd54f', font: 20 }), roughness: 0.9 }));
      const dip = canvasTex(256, 192, (c, w, h) => {
        c.fillStyle = '#fbf6e9'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#b8860b'; c.lineWidth = 8; c.strokeRect(10, 10, w - 20, h - 20);
        c.fillStyle = '#5d4037'; c.textAlign = 'center';
        c.font = 'bold 20px Georgia, serif'; c.fillText('1er PRIX', w / 2, 56);
        c.font = '16px Georgia, serif'; c.fillText('Meilleure baguette', w / 2, 92); c.fillText('de Lyon 2026', w / 2, 114);
        c.fillStyle = '#c62828'; c.beginPath(); c.arc(w / 2, 150, 16, 0, Math.PI * 2); c.fill();
      });
      B.plane(-6.97, 1.75, 4.2, 0.6, 0.45, Math.PI / 2, new THREE.MeshStandardMaterial({ map: dip, roughness: 0.5 }));
      B.act({ x: -6.1, z: 4.2, r: 0.9, label: 'Lire le diplôme', act: (s) => s.game.hud.toast('« Premier prix de la meilleure baguette de Lyon 2026 ». Gégé l’a encadré au-dessus de la caisse… enfin presque.') });
      table(B, -6.6, 2.0, 0xe9e2d0, 0x333333);
      chair(B, -6.1, 1.6, 0x8d5b34, -1);
      chair(B, -6.1, 3.4, 0x8d5b34, 1);
      // A croquembouche on a pedestal by the window.
      B.cyl(5.6, 1.7, 0.32, 0, 0.85, B.mat(0xf3ead7, { roughness: 0.4 }), 'obst', 20);
      const choux = [];
      for (let k = 0; k < 70; k++) {
        const t = k / 70, r = 0.24 * (1 - t) + 0.03, a = k * 2.4;
        choux.push({ x: 5.6 + Math.cos(a) * r, y: 0.92 + t * 0.75, z: 1.7 + Math.sin(a) * r, sx: 0.035, sy: 0.033, sz: 0.035, c: 0xd9a05b });
      }
      const pm = inst(B, G.ball, choux, { rough: 0.35, metal: 0.05 });
      B.cyl(5.6, 1.7, 0.012, 1.67, 1.82, B.mat(0xffffff), null, 6);
      B.act({ x: 5.0, z: 1.2, r: 1.0, label: 'Chiper un chou de la pièce montée', cond: () => pm.count > 40, act: (s) => {
        pm.count--;
        if (s.watched()) { s.game.hud.toast('Martine : « Pas touche, c’est pour un mariage ! »'); s.alarm(1, 'vol'); }
        else s.heal(3, 'Un chou au caramel, croquant. Personne n’a rien vu (+3 santé).');
      } });
      // Jams and bags of pink pralines on the side wall.
      shelf(B, 6.1, 2.6, 7, 4.6, 1.6, ['#c2185b', '#e0559a', '#e65100', '#6a1b9a', '#f9a825', '#8d6e63'], 11, 0x8d5b34);
      B.act({ x: -1, z: 4.3, r: 1.25, label: 'Commander à la boulangère', act: (s) => menu(s, 'Boulangerie-pâtisserie', 'Martine : « Bonjour ! Qu’est-ce qui vous ferait plaisir ? »', BAKERY_MENU, 'Martine') });
      for (const x of [-4.5, -1.5, 1.5]) pendant(B, x, 5.3, 0.85);

      // ---- The bakehouse ----
      hplane(B, 0, 0.004, 10.5, 14, 3, new THREE.MeshStandardMaterial({ map: repeatTex(tileTexture('#c9c4bb', '#bdb7ad', 8), 4, 1), roughness: 0.6 }));
      // Deck oven: three decks, glowing doors.
      B.box(-6.6, 11, -1, 12, 0, 2.5, steel, 'obst');
      B.box(-6.6, 10.95, -1, 11, 2.3, 2.5, B.mat(0x8d9399, { metalness: 0.7, roughness: 0.4 }), null, false);
      B.ovenMat = new THREE.MeshStandardMaterial({ color: 0x1a0d05, emissive: 0xff7a1a, emissiveIntensity: 0.55, roughness: 0.2 });
      for (const y of [0.55, 1.15, 1.75]) {
        B.plane(-3.8, y, 10.94, 4.9, 0.34, 0, B.ovenMat);
        B.box(-6.2, 10.84, -1.4, 10.88, y + 0.19, y + 0.22, steel, null, false);
      }
      const panel = canvasTex(128, 64, (c, w, h) => { c.fillStyle = '#0b0b0b'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff5722'; c.font = 'bold 30px monospace'; c.textAlign = 'center'; c.fillText('250°', w / 2, 44); });
      B.plane(-1.35, 2.1, 10.94, 0.4, 0.2, 0, glowMat(panel, 0.9));
      B.box(-6.6, 11.2, -1, 12, 2.5, 3.3, B.mat(0x9ea4aa, { metalness: 0.6, roughness: 0.45 }), null, false);
      // The baker's peel leaning on the oven.
      const peel = B.box(-0.9, 10.7, -0.86, 10.95, 0.1, 2.0, B.mat(0xb08550), null, false);
      peel.rotation.x = 0.08;
      B.box(-0.98, 10.6, -0.78, 11.05, 0.05, 0.35, B.mat(0xc19a6b), null, false);
      // Proofing trolley with dough on its trays.
      B.box(0, 11.1, 1, 11.9, 0, 0.05, steel, 'obst');
      for (const [x, z] of [[0.02, 11.12], [0.95, 11.12], [0.02, 11.85], [0.95, 11.85]]) B.box(x, z, x + 0.03, z + 0.03, 0, 1.9, steel, null, false);
      const dough = [];
      for (let lv = 0; lv < 7; lv++) {
        const y = 0.3 + lv * 0.24;
        B.box(0.03, 11.14, 0.97, 11.86, y - 0.01, y, B.mat(0x5c5c5c, { metalness: 0.5 }), null, false);
        for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) dough.push({ x: 0.15 + a * 0.23, y: y + 0.03, z: 11.27 + b * 0.24, sx: 0.07, sy: 0.04, sz: 0.07, c: 0xf2e6cf });
      }
      inst(B, G.ball, dough, { rough: 0.9 });
      // Kneading machine.
      B.cyl(2.9, 11.2, 0.42, 0, 0.55, B.mat(0xe0e0e0, { metalness: 0.5, roughness: 0.35 }), 'obst', 20);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.34, 0.38, 24, 1, true), B.mat(0xd0d4d8, { metalness: 0.85, roughness: 0.25, side: THREE.DoubleSide }));
      bowl.position.set(2.9, 0.74, 11.2);
      B.group.add(bowl);
      const doughBall = new THREE.Mesh(new THREE.SphereGeometry(0.33, 18, 10), B.mat(0xf1e4c8, { roughness: 0.9 }));
      doughBall.scale.y = 0.45; doughBall.position.set(2.9, 0.72, 11.2);
      B.group.add(doughBall);
      B.box(3.3, 11.05, 3.5, 11.4, 0.55, 1.45, B.mat(0xe0e0e0, { metalness: 0.5 }), null, false);
      B.box(2.85, 11.05, 3.5, 11.4, 1.3, 1.5, B.mat(0xe0e0e0, { metalness: 0.5 }), null, false);
      const mixer = new THREE.Group();
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 12, Math.PI * 1.5), steel);
      hook.position.y = -0.35; hook.rotation.y = 0.4;
      mixer.add(hook);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 8), steel);
      shaft.position.y = -0.12;
      mixer.add(shaft);
      mixer.position.set(2.95, 1.3, 11.2);
      B.group.add(mixer);
      B.mixer = mixer;
      B.act({ x: 2.9, z: 10.2, r: 1.0, label: 'Mettre le pétrin en marche', act: (s) => { B.mixT = 5; s.game.audio.noiseBurst(5, 160, 0.18, 0.5); s.game.hud.toast('Le pétrin tourne en grondant. La pâte se met à luire.'); } });
      // Work table with dough, scale and rolling pin.
      B.box(6, 9.5, 6.95, 11.9, 0.86, 0.9, steel, 'obst');
      B.box(6.05, 9.55, 6.9, 11.85, 0, 0.86, B.mat(0x9e9e9e, { metalness: 0.6 }), null, false);
      hplane(B, 6.45, 0.905, 10.4, 0.8, 1.2, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.55 }));
      for (let k = 0; k < 6; k++) {
        const d = new THREE.Mesh(G.ball, B.mat(0xf2e6cf, { roughness: 0.9 }));
        d.scale.set(0.08, 0.05, 0.08); d.position.set(6.25 + (k % 2) * 0.35, 0.94, 9.9 + Math.floor(k / 2) * 0.3);
        B.group.add(d);
      }
      B.prop(propGroup(B, 6.5, 0.9, 11.4, Math.PI / 2, 0.03, (add) => {
        add(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 12), B.mat(0xc19a6b, { roughness: 0.6 }), 0, 0.03, 0).rotation.z = Math.PI / 2;
        for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), B.mat(0x8d6e4a), s * 0.25, 0.03, 0).rotation.z = Math.PI / 2;
      }), { half: [0.25, 0.03, 0.03], mass: 0.8, name: 'le rouleau à pâtisserie', color: 0xc19a6b });
      B.box(6.2, 11.6, 6.5, 11.85, 0.9, 0.98, B.mat(0xfafafa, { roughness: 0.3 }), null, false);
      // Flour sacks against the wall.
      flourSack(B, -6.4, 0, 9.6, Math.PI / 2);
      flourSack(B, -6.4, 0, 10.4, Math.PI / 2);
      flourSack(B, -6.4, 0.27, 10.0, Math.PI / 2 + 0.1);
      flourSack(B, -5.6, 0, 9.5, 0.2);
      B.act({ x: -3.8, z: 10.3, r: 1.2, label: 'Aider le boulanger : enfourner (payé)', act: (s) => bakeJob(s, B) });
      // Staff and customers.
      B.npc('cashier', -1, 6.5, Math.PI, { till, name: 'Martine, la boulangère', outfit: { female: true, top: 0xf8f1e6, bottom: 0x3e2723, jacket: null, bag: null, legs: 'pants', hat: null, hairStyle: 'bun' } });
      B.npc('cook', -3.6, 10.2, 0, { name: 'Gégé, le boulanger', anim: 'work', outfit: { top: 0xffffff, bottom: 0xeeeeee, jacket: null, bag: null, legs: 'pants', hat: 0xffffff, sleeves: 'short', beard: false } });
      B.npc('regular', -1.1, 3.4, 0, { name: 'Une cliente', anim: 'idle', outfit: { female: true, bag: 0x6d4c41 } });
      B.npc('regular', -0.9, 2.3, 0, { anim: 'phone' });
      B.npc('customer', 2.5, 3.2, Math.PI / 2);
      for (const [x, z] of [[2.5, 3.2], [4.4, 4.2], [-3.2, 3.6], [4.6, 2.6], [0.5, 2.0]]) B.spot(x, z);
      B.light(-2.5, 3, 0xffe2b8, 28); B.light(2.5, 6.8, 0xffe8c8, 22); B.light(-2, 10.3, 0xffcf9a, 24);
    },
  };
}

// ---- Pharmacy -----------------------------------------------------------------
const PHARMA_MENU = [
  { label: 'Boîte de pansements', price: 3, heal: 15, msg: 'Quelques pansements bien placés (+15 santé).' },
  { label: 'Paracétamol, boîte de 8', price: 2, heal: 25, drink: true, msg: 'Deux comprimés avec un verre d’eau : la douleur s’estompe (+25 santé).' },
  { label: 'Vitamine C effervescente', price: 5, stamina: true, drink: true, msg: 'Pschiiit… Vous vous sentez d’attaque (endurance au maximum).' },
  { label: 'Pastilles pour la gorge', price: 4, heal: 8 },
  { label: 'Trousse de premiers secours', price: 25, heal: 70, dur: 4, msg: 'Désinfectant, compresses, bandages : vous voilà rafistolé (+70 santé).' },
  { label: 'Remède anti-gueule de bois', price: 6, sober: true, drink: true, msg: 'Le sol arrête enfin de tanguer.' },
  { label: 'Crème solaire indice 50', price: 12, msg: 'Indispensable pour le soleil lyonnais de décembre. Le pharmacien sourit poliment.' },
];

function drawerTexture() {
  return canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#e8ecef'; c.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) {
      for (let k = 0; k < 12; k++) {
        const x = k * (w / 12), y = r * (h / 8);
        c.fillStyle = '#fbfcfd'; c.fillRect(x + 2, y + 2, w / 12 - 4, h / 8 - 4);
        c.fillStyle = '#9aa5ad'; c.fillRect(x + w / 24 - 8, y + h / 16 + 2, 16, 3);
        c.fillStyle = '#c8d0d6'; c.fillRect(x + 6, y + 5, w / 12 - 12, 7);
      }
    }
  });
}

function pharmacie() {
  const callBoard = { canvas: null, tex: null, n: 41 };
  const drawBoard = (num, desk) => {
    const c = callBoard.canvas.getContext('2d');
    c.fillStyle = '#0b2e13'; c.fillRect(0, 0, 256, 96);
    c.fillStyle = '#69f0ae'; c.font = 'bold 34px monospace'; c.textAlign = 'center';
    c.fillText(`N° ${num}`, 128, 44);
    c.font = '20px monospace'; c.fillText(desk ? `COMPTOIR ${desk}` : 'PATIENTEZ SVP', 128, 78);
    callBoard.tex.needsUpdate = true;
  };
  return {
    id: 'pharmacie', brand: 'pharmacie', size: [14, 12], height: 3.6, generic: 'pharmacie',
    welcome: 'Néons blancs, rayons bien rangés et l’odeur de savon : une pharmacie de quartier.',
    onEnter(s) { if (callBoard.tex) drawBoard(callBoard.n, 1); },
    update(s, dt) {
      const B = s.current.B, g = s.game;
      if (B.stand) B.stand.rotation.y += dt * 0.5;
      if (B.robotBoxes) for (const b of B.robotBoxes) { b.position.x += dt * 0.35; if (b.position.x > 0.9) b.position.x = -0.9; }
      if (s.flags.pharmaTicket && !s.flags.pharmaCalled) {
        s.flags.pharmaWait -= dt;
        if (s.flags.pharmaWait <= 0) {
          s.flags.pharmaCalled = true;
          drawBoard(s.flags.pharmaTicket, rand.int(1, 2));
          g.audio.chime();
          g.hud.toast(`« Numéro ${s.flags.pharmaTicket}, au comptoir s’il vous plaît. » C’est vous !`);
        }
      }
    },
    build(B) {
      B.shell({ floor: tileTexture('#f4f6f6', '#e8eded', 6), floorTile: 3, wall: 0xfdfdfd, frame: 0x2e7d32, ceiling: 0xfafafa });
      const green = B.mat(0x2e7d32, { roughness: 0.4 }), white = B.mat(0xffffff, { roughness: 0.25 }), dark = B.mat(0x263238, { roughness: 0.4 });
      // A green band around the room.
      B.box(-7, 0.3, -6.97, 12, 2.62, 2.74, green, null, false);
      B.box(6.97, 0.3, 7, 12, 2.62, 2.74, green, null, false);
      B.box(-7, 11.97, 7, 12, 2.62, 2.74, green, null, false);
      const PAL = ['#ffffff', '#e3f2fd', '#c8e6c9', '#2e7d32', '#1565c0', '#f48fb1', '#ffcc80', '#b0bec5', '#ff8a65'];
      // Wall shelving and two gondolas.
      shelf(B, -7, 2.4, -6, 7.4, 1.8, PAL, 21, 0xffffff);
      shelf(B, 6, 4, 7, 7.4, 1.8, PAL, 22, 0xffffff);
      shelf(B, -3.6, 2.6, -2.6, 6.4, 1.4, PAL, 23, 0xf2f2f2);
      shelf(B, 2.6, 2.6, 3.6, 6.4, 1.4, PAL, 24, 0xf2f2f2);
      // Promotion stands at the gondola ends.
      for (const [x, txt] of [[-3.1, 'CRÈME SOLAIRE −30 %'], [3.1, 'TISANES DU LYONNAIS']]) {
        B.box(x - 0.4, 2.1, x + 0.4, 2.5, 0, 0.9, B.mat(0xffffff), null, false);
        const t = canvasTex(256, 128, (c, w, h) => { c.fillStyle = '#2e7d32'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 22px Helvetica, Arial'; c.textAlign = 'center'; c.fillText(txt, w / 2, 72); });
        B.plane(x, 1.25, 2.08, 0.8, 0.4, Math.PI, glowMat(t, 0.3));
        const boxes = [];
        for (let k = 0; k < 8; k++) boxes.push({ x: x - 0.3 + (k % 4) * 0.2, y: 0.98 + Math.floor(k / 4) * 0.16, z: 2.3, sx: 0.14, sy: 0.15, sz: 0.1, c: x < 0 ? 0xffb300 : 0x8bc34a });
        inst(B, pastryGeos().box, boxes, { rough: 0.5 });
      }
      // The counter: three stations behind plexiglass.
      B.box(-5, 8, 4, 9, 0, 1.0, white, 'obst');
      B.box(-5.02, 7.97, 4.02, 8.0, 0.08, 0.95, green, null, false);
      B.box(-5.05, 7.95, 4.05, 9.05, 1.0, 1.05, B.mat(0xeceff1, { roughness: 0.2 }), null, false);
      const plexi = glass(0.12);
      const tills = [];
      [-3.4, -0.4, 2.5].forEach((x, i) => {
        B.plane(x, 1.4, 8.05, 0.9, 0.7, 0, plexi);
        B.box(x - 0.25, 8.6, x + 0.25, 8.64, 1.25, 1.55, B.mat(0x111111, { emissive: 0x0d47a1, emissiveIntensity: 0.6 }), null, false);
        B.box(x - 0.04, 8.62, x + 0.04, 8.7, 1.05, 1.25, dark, null, false);
        B.box(x + 0.35, 8.3, x + 0.45, 8.45, 1.05, 1.09, dark, null, false);
        const balms = [];
        for (let k = 0; k < 10; k++) balms.push({ x: x - 0.4 + (k % 5) * 0.05, y: 1.08, z: 8.2 + Math.floor(k / 5) * 0.05, sx: 0.016, sy: 0.06, sz: 0.016, c: rand.pick([0xf48fb1, 0x90caf9, 0xa5d6a7, 0xffffff]) });
        inst(B, pastryGeos().cyl, balms, { rough: 0.3 });
        if (i < 2) tills.push(B.till({ x, z: 8.5, cash: [120, 380] }));
        B.act({ x, z: 7.3, r: 1.0, label: 'Demander conseil au pharmacien', act: (s) => {
          if (!s.flags.pharmaCalled && !s.flags.pharmaAsked) { s.flags.pharmaAsked = true; s.game.hud.toast('La pharmacienne : « Vous avez pris un ticket ? Bon… pour cette fois. »'); }
          menu(s, 'Pharmacie', 'La pharmacienne : « Qu’est-ce qui ne va pas ? »', PHARMA_MENU, 'La pharmacienne');
        } });
      });
      // Number board hanging over the counter.
      callBoard.canvas = document.createElement('canvas');
      callBoard.canvas.width = 256; callBoard.canvas.height = 96;
      callBoard.tex = new THREE.CanvasTexture(callBoard.canvas);
      callBoard.tex.colorSpace = THREE.SRGBColorSpace;
      drawBoard(callBoard.n, 1);
      B.box(-1.6, 7.5, 0.6, 7.6, 2.5, 3.0, dark, null, false);
      B.plane(-0.5, 2.75, 7.48, 2.0, 0.42, Math.PI, glowMat(callBoard.tex, 1.0));
      B.box(-1.2, 7.53, -1.18, 7.57, 3.0, 3.6, dark, null, false);
      B.box(0.18, 7.53, 0.2, 7.57, 3.0, 3.6, dark, null, false);
      // Drawer wall and the dispensing robot behind glass.
      B.box(-6, 11.4, 4, 12, 0, 2.4, B.mat(0xe8ecef), 'obst');
      const dt = drawerTexture();
      B.plane(-3.5, 1.2, 11.39, 5, 2.4, Math.PI, new THREE.MeshStandardMaterial({ map: dt, roughness: 0.4 }));
      B.plane(2.5, 1.2, 11.39, 3, 2.4, Math.PI, new THREE.MeshStandardMaterial({ map: dt, roughness: 0.4 }));
      B.plane(0, 1.4, 11.37, 2, 2.0, Math.PI, glass(0.25));
      B.box(-1, 11.4, 1, 11.42, 0.4, 2.4, B.mat(0x37474f), null, false);
      B.box(-1, 11.4, 1, 11.9, 0.38, 0.4, B.mat(0x90a4ae, { metalness: 0.6 }), null, false);
      B.box(-1, 11.4, 1, 11.42, 2.38, 2.42, new THREE.MeshStandardMaterial({ color: 0x40c4ff, emissive: 0x40c4ff, emissiveIntensity: 1.2 }), null, false);
      const robotBoxes = [];
      for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(pastryGeos().box, B.mat(rand.pick([0xffffff, 0xe3f2fd, 0xc8e6c9])));
        b.scale.set(0.16, 0.06, 0.1);
        b.position.set(-0.9 + k * 0.45, 0.43, 11.65);
        B.group.add(b);
        robotBoxes.push(b);
      }
      B.box(-0.05, 11.6, 0.05, 11.7, 0.6, 2.3, B.mat(0xb0bec5, { metalness: 0.8, roughness: 0.3 }), null, false);
      B.robotBoxes = robotBoxes;
      // The green cross inside, over the drawers.
      const crossMat = new THREE.MeshStandardMaterial({ color: 0x00c853, emissive: 0x00e676, emissiveIntensity: 1.0 });
      B.box(-0.35, 11.3, 0.35, 11.38, 2.95, 3.15, crossMat, null, false);
      B.box(-0.1, 11.3, 0.1, 11.38, 2.7, 3.4, crossMat, null, false);
      // Back room behind a locked door, a safe inside.
      const wallM = B.mat(0xfdfdfd, { roughness: 0.85 });
      B.wallX(8, 4, 7, wallM);
      B.wallZ(4, 9, 12, wallM, [[9, 10]]);
      const door = B.box(4.42, 9.05, 4.58, 9.95, 0, 2.4, B.mat(0x78909c, { roughness: 0.5 }));
      B.solid(4, 9, 5, 10, 'wall');
      const sign = canvasTex(128, 48, (c, w, h) => { c.fillStyle = '#c62828'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 16px Helvetica'; c.textAlign = 'center'; c.fillText('PRIVÉ', w / 2, 30); });
      B.plane(4.4, 1.9, 9.5, 0.4, 0.15, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: sign }));
      const backRoom = { open: false };
      B.act({ x: 3.3, z: 9.5, r: 1.0, cond: () => !backRoom.open, label: 'Réserve (privé) : crocheter la serrure', act: (s) => {
        let ok = 0;
        const pick = (i) => s.doMeter(`Crochetage : goupille ${i + 1}/2`, 1.0, [0.58, 0.7], (res) => {
          if (res === 'parfait') ok++;
          if (i === 0) { pick(1); return; }
          if (ok === 0) { s.game.audio.fail(); s.game.hud.toast('Le crochet glisse. Réessayez.'); return; }
          backRoom.open = true; door.visible = false; B.open(4, 9, 5, 10);
          s.game.audio.click();
          if (s.watched()) { s.game.hud.toast('La pharmacienne : « Hé ! Vous n’avez rien à faire là ! »'); s.alarm(1, 'intrusion'); }
          else s.game.hud.toast('Clic. La porte de la réserve s’ouvre.');
        }, { heading: Math.PI / 2 });
        pick(0);
      } });
      // Inside: shelves of cartons, a desk, the safe.
      const cartons = [];
      for (let lv = 0; lv < 4; lv++) for (let k = 0; k < 5; k++) cartons.push({ x: 5.2 + k * 0.32, y: 0.25 + lv * 0.5, z: 11.7, sx: 0.28, sy: 0.3, sz: 0.4, ry: rand.range(-0.05, 0.05), c: rand.pick([0xc8a165, 0xb8935a, 0xd7b27a]) });
      inst(B, pastryGeos().box, cartons, { rough: 0.9 });
      B.box(5, 11.4, 6.8, 12, 0, 0.05, B.mat(0x777777), 'obst');
      B.box(6.1, 9.1, 6.95, 9.7, 0, 0.95, B.mat(0x37474f, { metalness: 0.7, roughness: 0.35 }), 'obst');
      B.cyl(6.5, 9.08, 0.08, 0.6, 0.62, B.mat(0xbdbdbd, { metalness: 0.9 }), null, 16).rotation.x = Math.PI / 2;
      const safe = { robbedAt: -1e9 };
      B.act({ x: 6.0, z: 10.5, r: 1.0, label: 'Percer le coffre-fort', act: (s) => {
        const g = s.game;
        if (g.time - safe.robbedAt < 300) { g.hud.toast('Le coffre est vide. Revenez plus tard.'); return; }
        let ok = 0;
        const turn = (i) => s.doMeter(`Combinaison : chiffre ${i + 1}/3`, 0.9 + i * 0.2, [0.6, 0.7], (res) => {
          if (res === 'parfait') ok++;
          g.audio.click();
          if (i < 2) { turn(i + 1); return; }
          if (ok < 2) { g.audio.fail(); g.hud.toast(`${ok}/3 chiffres : le coffre résiste.`); return; }
          safe.robbedAt = g.time;
          const amount = rand.int(150, 320);
          for (let k = 0; k < 4; k++) g.pickups.spawn('cash', s.current.B.ox + 6 + rand.range(-0.3, 0.3), s.current.B.oz + 10.3 + rand.range(-0.3, 0.3), { amount: Math.round(amount / 4), ttl: 60 });
          g.audio.cash();
          g.hud.toast(`Le coffre s’ouvre : ${amount} € en liasses ! Une alarme silencieuse clignote…`);
          s.alarm(2, 'cambriolage');
          g.police.setWanted(Math.max(g.police.wanted, 2), s.current.door.x, s.current.door.z);
        }, { heading: Math.PI });
        turn(0);
      } });
      B.box(5.15, 11.0, 5.95, 11.38, 0.72, 0.76, B.mat(0xd7ccc8), null);
      B.box(5.2, 11.05, 5.6, 11.3, 0.76, 0.98, B.mat(0x111111, { emissive: 0x0d47a1, emissiveIntensity: 0.4 }), null, false);
      // Blood pressure kiosk and scale.
      B.box(6.0, 1.3, 6.9, 2.2, 0, 1.3, B.mat(0xeceff1, { roughness: 0.3 }), 'obst');
      B.box(6.0, 1.28, 6.9, 1.31, 0.9, 1.25, B.mat(0x111111, { emissive: 0x1b5e20, emissiveIntensity: 0.7 }), null, false);
      B.cyl(6.1, 1.75, 0.07, 0.95, 1.08, B.mat(0x1565c0), null, 14).rotation.z = Math.PI / 2;
      B.box(5.25, 1.45, 5.75, 1.95, 0.42, 0.47, B.mat(0x1565c0), null, false);
      for (const [x, z] of [[5.3, 1.5], [5.7, 1.5], [5.3, 1.9], [5.7, 1.9]]) B.box(x - 0.02, z - 0.02, x + 0.02, z + 0.02, 0, 0.42, dark, null, false);
      B.act({ x: 5.5, z: 1.7, r: 0.9, label: 'Prendre sa tension', act: (s) => {
        const back = onMachine(s, 5.5, 1.7, Math.PI / 2);
        s.doAction('Le brassard se gonfle…', 4, () => {
          back();
          const g = s.game, w = g.police.wanted;
          const sys = Math.round(11 + w * 1.6 + (g.cam.drunk ? 1 : 0) + (100 - g.player.health) / 30 + rand.range(0, 1.2));
          const dia = Math.round(7 + w * 0.8 + rand.range(0, 1.5));
          g.audio.beep();
          g.hud.toast(`Tension : ${sys}/${dia}. ${sys >= 15 ? 'L’écran clignote en rouge : « Consultez un médecin. » Le stress de la cavale ?' : 'Tout va bien. L’écran affiche un smiley.'}`);
        }, { anim: 'sit', heading: Math.PI / 2, sound: () => s.game.audio.noiseBurst(3.5, 300, 0.08) });
      } });
      B.box(5.1, 3.0, 5.5, 3.4, 0, 0.06, B.mat(0xf5f5f5, { roughness: 0.3 }), null, false);
      B.box(5.25, 3.36, 5.35, 3.42, 0.06, 1.2, dark, null, false);
      B.box(5.15, 3.3, 5.45, 3.45, 1.2, 1.45, B.mat(0x111111, { emissive: 0xff6f00, emissiveIntensity: 0.6 }), null, false);
      B.act({ x: 5.3, z: 3.2, r: 0.7, label: 'Monter sur la balance', act: (s) => {
        const g = s.game;
        const kg = (68 + (g.stats.fitness || 0) * 0.06 + g.save.pralines.length * 0.15 + rand.range(-0.4, 0.4)).toFixed(1);
        g.audio.beep();
        g.hud.toast(`La balance affiche ${kg.replace('.', ',')} kg. Dont ${g.save.pralines.length * 150} g de pralines retrouvées.`);
      } });
      // Rotating sunglasses stand.
      const stand = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.7, 8), B.mat(0xbdbdbd, { metalness: 0.8 }));
      pole.position.y = 0.85; stand.add(pole);
      const lensM = B.mat(0x111111, { roughness: 0.05, metalness: 0.5 }), frameM = [B.mat(0x212121), B.mat(0xc62828), B.mat(0xffffff), B.mat(0xd4af37, { metalness: 0.8 })];
      for (let lv = 0; lv < 4; lv++) for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + lv * 0.4, y = 0.8 + lv * 0.25;
        const gg = new THREE.Group();
        for (const sx of [-0.045, 0.045]) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.035, 12), lensM); l.position.x = sx; gg.add(l); }
        const br = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.01), frameM[(lv + k) % 4]);
        br.position.y = 0.03; gg.add(br);
        gg.position.set(Math.sin(a) * 0.13, y, Math.cos(a) * 0.13);
        gg.rotation.y = a;
        stand.add(gg);
      }
      stand.position.set(4.6, 0, 1.3);
      B.group.add(stand);
      B.stand = stand;
      B.solid(4, 1, 5, 2);
      B.act({ x: 3.9, z: 1.3, r: 0.8, label: 'Essayer des lunettes de soleil', act: (s) => s.game.hud.toast(rand.pick([
        'Dans le petit miroir : une star de la Croix-Rousse. 89 €, quand même.',
        'Des lunettes roses en forme de cœur. Ça ne vous va pas du tout.',
        'Des lunettes d’aviateur : vous vous sentez prêt pour une cavale.',
      ])) });
      // Ticket machine by the door.
      B.box(-2.25, 1.35, -2.15, 1.45, 0, 1.1, dark, null, false);
      B.box(-2.4, 1.25, -2.0, 1.55, 1.1, 1.45, B.mat(0x2e7d32), null, false);
      B.cyl(-2.2, 1.24, 0.04, 1.28, 1.3, B.mat(0xd32f2f, { emissive: 0x550000 }), null, 12).rotation.x = Math.PI / 2;
      B.act({ x: -2.2, z: 0.9, r: 0.8, label: 'Prendre un ticket', act: (s) => {
        if (s.flags.pharmaTicket && !s.flags.pharmaCalled) { s.game.hud.toast(`Vous avez déjà le ticket n° ${s.flags.pharmaTicket}. Patience…`); return; }
        callBoard.n++;
        s.flags.pharmaTicket = callBoard.n + 2; s.flags.pharmaCalled = false; s.flags.pharmaWait = 7;
        s.game.audio.click();
        s.game.hud.toast(`Ticket n° ${s.flags.pharmaTicket}. L’écran affiche le ${callBoard.n}…`);
        drawBoard(callBoard.n, 2);
      } });
      // Defibrillator box on the wall.
      B.box(-6.97, 7.6, -6.85, 8.1, 1.3, 1.8, B.mat(0x2e7d32, { emissive: 0x0b3d12 }), null, false);
      const aed = canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#2e7d32'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 18px Helvetica'; c.textAlign = 'center'; c.fillText('DAE', w / 2, 26); c.fillStyle = '#ff5252'; c.fillRect(24, 34, 16, 16); });
      B.plane(-6.84, 1.55, 7.85, 0.45, 0.45, Math.PI / 2, new THREE.MeshStandardMaterial({ map: aed }));
      B.act({ x: -6.2, z: 7.9, r: 0.8, label: 'Ouvrir le défibrillateur', act: (s) => { s.game.audio.alarm(); s.game.hud.toast('Voix : « Appelez les secours. Ne touchez pas le patient. » Toute la pharmacie vous regarde.'); } });
      // Staff and customers.
      B.npc('cashier', -3.4, 9.7, Math.PI, { till: tills[0], name: 'La pharmacienne', outfit: { female: true, top: 0xffffff, jacket: 0xffffff, bottom: 0x37474f, bag: null, legs: 'pants', hat: null } });
      B.npc('cashier', -0.4, 9.7, Math.PI, { till: tills[1], name: 'Le pharmacien', outfit: { female: false, top: 0xe3f2fd, jacket: 0xffffff, bottom: 0x263238, bag: null, legs: 'pants', hat: null } });
      B.npc('manager', -5.6, 10.4, Math.PI / 2, { name: 'La préparatrice', anim: 'work', outfit: { female: true, jacket: 0xffffff, bag: null, legs: 'pants', hat: null } });
      B.npc('customer', -1.5, 4.5, 0);
      B.npc('customer', 4.8, 5.0, Math.PI);
      B.npc('regular', -0.4, 6.9, 0, { anim: 'idle', name: 'Un client' });
      for (const [x, z] of [[-1.5, 4.5], [-4.6, 3.5], [4.8, 5.0], [1.2, 3.0], [-4.8, 6.6], [4.6, 3.0]]) B.spot(x, z);
      B.light(-3, 4, 0xf2f7ff, 26); B.light(3, 5, 0xf2f7ff, 26); B.light(-1, 10, 0xf6fbff, 22);
    },
  };
}

// ---- Bar-tabac with a PMU corner -------------------------------------------------
const BAR_MENU = [
  { label: 'Petit noir au comptoir', price: 2, stamina: true, drink: true, msg: 'Un petit noir bien serré, debout au zinc. Vous voilà réveillé.' },
  { label: 'Demi pression', price: 4, drunk: 14, drink: true, msg: 'Un demi bien frais. La mousse vous fait une moustache.' },
  { label: 'Pastis, beaucoup d’eau', price: 4, drunk: 20, drink: true, msg: 'Un jaune. Les habitués vous racontent la finale de 2002.' },
  { label: 'Diabolo menthe', price: 3, heal: 5, drink: true },
  { label: 'Croque-monsieur', price: 6, heal: 30 },
  { label: 'Œuf dur', price: 1, heal: 6, msg: 'Un œuf dur avec une pincée de sel, à l’ancienne (+6 santé).' },
  { label: 'Tournée générale !', price: 25, act: (s) => {
    s.game.audio.pass();
    s.game.hud.toast('Tournée générale ! Tout le bar trinque à votre santé.');
    setTimeout(() => { if (s.current) revealPralines(s, 2, 'Un habitué reconnaissant'); }, 2500);
  } },
];

const HORSES = [
  { n: 'Praline Express', odds: 3, c: '#e0559a' },
  { n: 'Gone de Lyon', odds: 4, c: '#1e88e5' },
  { n: 'Fourvière Star', odds: 6, c: '#fbc02d' },
  { n: 'Quenelle Volante', odds: 9, c: '#43a047' },
  { n: 'Canut Rapide', odds: 14, c: '#8e24aa' },
  { n: 'Petit Guignol', odds: 25, c: '#e53935' },
];
const STAKE = 10;

function makeRace() {
  return { state: 'idle', t: 14, pos: HORSES.map(() => 0), sp: HORSES.map(() => 0), wob: HORSES.map(() => 0), winner: -1, order: [], bet: null, drawT: 0 };
}

function startRace(R) {
  const w = HORSES.map((h) => 1 / h.odds), tot = w.reduce((a, b) => a + b, 0);
  let r = rand() * tot, win = 0;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) { win = i; break; } }
  R.winner = win; R.state = 'race'; R.t = 0;
  R.pos = HORSES.map(() => 0);
  R.sp = HORSES.map((h, i) => (i === win ? 1 : rand.range(0.86, 0.97)) / 15);
  R.wob = HORSES.map(() => rand() * 6);
}

function drawRace(c, R) {
  const w = 512, h = 288;
  if (R.state === 'race') {
    c.fillStyle = '#2e7d32'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0b3d12'; c.fillRect(0, 0, w, 34);
    c.fillStyle = '#fff'; c.font = 'bold 18px Helvetica, Arial'; c.textAlign = 'left';
    c.fillText('VINCENNES · PRIX DE LA PRALINE ROSE', 12, 23);
    for (let i = 0; i < HORSES.length; i++) {
      const y = 48 + i * 38;
      c.fillStyle = i % 2 ? '#b08a5a' : '#a37d4f'; c.fillRect(0, y, w, 34);
      c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(0, y, w, 2);
    }
    for (let k = 0; k < 9; k++) { c.fillStyle = k % 2 ? '#111' : '#fff'; c.fillRect(470, 48 + k * 25, 10, 25); }
    let lead = 0;
    HORSES.forEach((hs, i) => {
      if (R.pos[i] > R.pos[lead]) lead = i;
      const x = 24 + R.pos[i] * 440, y = 65 + i * 38;
      const gal = Math.sin(R.t * 14 + i) * 3;
      c.fillStyle = '#4e342e'; c.beginPath(); c.ellipse(x, y + gal * 0.3, 22, 9, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(x + 22, y - 6 + gal * 0.3, 9, 5, -0.6, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#4e342e'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(x - 12, y + 6); c.lineTo(x - 16 - gal, y + 16); c.moveTo(x + 12, y + 6); c.lineTo(x + 16 + gal, y + 16); c.stroke();
      c.fillStyle = hs.c; c.beginPath(); c.arc(x - 2, y - 11, 7, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.font = 'bold 12px Helvetica'; c.textAlign = 'center'; c.fillText(String(i + 1), x - 2, y - 7);
    });
    c.fillStyle = 'rgba(0,0,0,0.7)'; c.fillRect(0, h - 22, w, 22);
    c.fillStyle = '#ffeb3b'; c.font = 'bold 15px Helvetica'; c.textAlign = 'left';
    c.fillText(`En tête : n° ${lead + 1}, ${HORSES[lead].n} !`, 10, h - 6);
    return;
  }
  c.fillStyle = '#0b3d12'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#fff'; c.textAlign = 'center';
  if (R.state === 'result') {
    c.font = 'bold 40px Helvetica, Arial'; c.fillText('ARRIVÉE', w / 2, 60);
    R.order.slice(0, 3).forEach((i, k) => {
      c.fillStyle = HORSES[i].c; c.fillRect(110, 92 + k * 58, 46, 46);
      c.fillStyle = '#fff'; c.font = 'bold 28px Helvetica'; c.fillText(String(i + 1), 133, 126 + k * 58);
      c.textAlign = 'left'; c.font = 'bold 24px Helvetica'; c.fillText(`${k + 1}er  ${HORSES[i].n}`.replace('2er', '2e').replace('3er', '3e'), 172, 124 + k * 58);
      c.textAlign = 'center';
    });
    return;
  }
  c.font = 'bold 22px Helvetica, Arial'; c.fillText('PMU · PROCHAIN DÉPART', w / 2, 32);
  c.font = 'bold 18px Helvetica'; c.fillStyle = '#ffeb3b'; c.fillText(`Départ dans ${Math.max(0, Math.ceil(R.t))} s · mise ${STAKE} €`, w / 2, 58);
  HORSES.forEach((hs, i) => {
    const y = 84 + i * 30;
    c.fillStyle = hs.c; c.fillRect(40, y - 18, 26, 24);
    c.fillStyle = '#fff'; c.font = 'bold 16px Helvetica'; c.textAlign = 'center'; c.fillText(String(i + 1), 53, y);
    c.textAlign = 'left'; c.font = '17px Helvetica'; c.fillText(hs.n, 80, y);
    c.textAlign = 'right'; c.fillText(`cote ${hs.odds}`, 470, y);
  });
  if (R.bet) { c.fillStyle = '#ffeb3b'; c.textAlign = 'center'; c.font = 'bold 15px Helvetica'; c.fillText(`Votre pari : n° ${R.bet.horse + 1}, ${R.bet.stake} €`, w / 2, h - 10); }
}

function scratchCard(s) {
  const g = s.game;
  if (g.money < 2) { g.hud.toast('Le buraliste : « C’est 2 €, le ticket. »'); g.audio.fail(); return; }
  g.addMoney(-2); g.audio.cash();
  s.doAction('Vous grattez avec une pièce…', 2.2, () => {
    const r = rand();
    const win = r < 0.004 ? 1000 : r < 0.03 ? 50 : r < 0.12 ? 10 : r < 0.32 ? 2 : 0;
    if (!win) { g.hud.toast('Perdu. « C’est le prochain qui sera le bon », dit le buraliste.'); return; }
    g.addMoney(win);
    if (win >= 50) g.audio.pass(); else g.audio.cash();
    g.hud.toast(win >= 1000 ? 'JACKPOT ! 1 000 € ! Tout le bar se retourne.' : win >= 50 ? `Gagné ${win} € ! Le buraliste vous serre la main.` : `Gagné ${win} €. Remboursé, c’est déjà ça.`);
  }, { sound: () => g.audio.noiseBurst(2, 5200, 0.05, 0.6, 'highpass') });
}

function pinball(s, B) {
  const g = s.game;
  if (g.money < 1) { g.hud.toast('Il faut 1 € pour une partie.'); return; }
  g.addMoney(-1); g.audio.cash();
  let ball = 0, score = 0;
  const one = () => s.doMeter(`Flipper : bille ${ball + 1}/3 · ${score.toLocaleString('fr-FR')} pts`, 0.9 + ball * 0.15, [0.62, 0.74], (res) => {
    const pts = res === 'parfait' ? rand.int(40, 90) * 1000 : rand.int(2, 15) * 1000;
    score += pts; ball++;
    B.pinFlash = 1.5;
    g.audio.beep(); g.audio.tone(rand.pick([660, 880, 990]), 0.1, 0.05, 'square', 0.1);
    if (res === 'parfait' && rand() < 0.35) { score += 100000; g.hud.toast('MULTIBILLE PRALINE ! +100 000'); }
    if (ball < 3) { one(); return; }
    const best = Math.max(g.stats.pinballBest || 0, score);
    const record = score > (g.stats.pinballBest || 0);
    g.stats.pinballBest = best;
    if (score >= 250000) { g.audio.pass(); g.hud.toast(`${score.toLocaleString('fr-FR')} points : PARTIE GRATUITE ! (record ${best.toLocaleString('fr-FR')})`); g.addMoney(1); }
    else g.hud.toast(`Fin de partie : ${score.toLocaleString('fr-FR')} points.${record ? ' Nouveau record !' : ` Record : ${best.toLocaleString('fr-FR')}.`}`);
  }, { heading: Math.PI });
  one();
}

const HEADLINES = [
  'L’Équipe : « L’OL renverse Marseille au bout du temps additionnel ! »',
  'Le Progrès : « Pénurie de pralines roses : les pâtissiers inquiets. »',
  'Le Progrès : « Fête des Lumières : un million de visiteurs attendus. »',
  'L’Équipe : « Le LOU rugby en tête du championnat. »',
  'Le Progrès : « Une voiture finit dans la Saône, le conducteur s’en sort indemne. »',
  'Paris-Turf : « Praline Express, favori du Prix de Vincennes. »',
];

function bartabac() {
  const R = makeRace();
  const tv = { canvas: null, tex: null };
  return {
    id: 'tabac', brand: 'tabac', size: [16, 12], height: 3.4, generic: 'tabac',
    welcome: 'Le zinc, le PMU sur la télé, les habitués et le comptoir du tabac : un vrai bar de quartier.',
    update(s, dt) {
      const g = s.game, B = s.current.B;
      for (const f of B.fans || []) f.rotation.y += dt * 4;
      B.pinFlash = Math.max(0, (B.pinFlash || 0) - dt);
      if (B.pinMat) B.pinMat.emissiveIntensity = 0.6 + Math.sin(s.time * 6) * 0.15 + B.pinFlash;
      // The race on the TV.
      if (R.state === 'idle') {
        R.t -= dt;
        if (R.t <= 0) { startRace(R); g.hud.toast('« Et ils sont partis ! » Les habitués se tournent vers la télé.'); }
      } else if (R.state === 'race') {
        R.t += dt;
        const lead = R.pos[R.winner];
        HORSES.forEach((h, i) => {
          R.pos[i] = Math.min(1, R.pos[i] + dt * R.sp[i] * (1 + 0.35 * Math.sin(R.t * 1.3 + R.wob[i])));
          if (i !== R.winner) R.pos[i] = Math.min(R.pos[i], lead + 0.08, 0.985);
        });
        if (R.pos[R.winner] >= 1) {
          R.state = 'result'; R.t = 7;
          R.order = HORSES.map((h, i) => i).sort((a, b) => (a === R.winner ? -1 : b === R.winner ? 1 : R.pos[b] - R.pos[a]));
          if (R.bet) {
            if (R.bet.horse === R.winner) {
              const win = R.bet.stake * HORSES[R.winner].odds;
              g.addMoney(win); g.audio.pass();
              g.hud.toast(`Gagné ! ${HORSES[R.winner].n} l’emporte : vous touchez ${win} € !`);
            } else { g.audio.fail(); g.hud.toast(`Perdu : c’est ${HORSES[R.winner].n} qui gagne. Le ticket finit par terre.`); }
            R.bet = null;
          } else g.hud.toast(`Arrivée : ${HORSES[R.winner].n} gagne. Un habitué déchire son ticket.`);
        }
      } else {
        R.t -= dt;
        if (R.t <= 0) { R.state = 'idle'; R.t = 25; }
      }
      R.drawT -= dt;
      if (R.drawT <= 0 && tv.tex) { R.drawT = R.state === 'race' ? 0.1 : 0.5; drawRace(tv.canvas.getContext('2d'), R); tv.tex.needsUpdate = true; }
    },
    build(B) {
      B.shell({ floor: tileTexture('#2d2a27', '#d9d0bf', 10), floorTile: 2, wall: 0xe9dcc0, frame: 0x8b1a1a, panels: false, ceiling: 0xd8c8a4 });
      const zinc = B.mat(0xb8bec4, { metalness: 0.85, roughness: 0.32 }), wood = B.mat(0x5a3a22, { roughness: 0.5 });
      const bordeaux = B.mat(0x6d1b1b, { roughness: 0.55 }), dark = B.mat(0x1d1d1d, { roughness: 0.4 }), chrome = B.mat(0xe0e0e0, { metalness: 0.95, roughness: 0.15 });
      // Bordeaux wainscot and a brass rail.
      B.box(-8, 0.3, -7.96, 12, 0, 1.15, bordeaux, null, false);
      B.box(7.96, 0.3, 8, 12, 0, 1.15, bordeaux, null, false);
      B.box(-8, 11.96, 8, 12, 0, 1.15, bordeaux, null, false);
      // The zinc.
      B.box(-6, 7, 2, 8, 0, 1.05, wood, 'obst');
      B.box(-6.08, 6.92, 2.08, 8.05, 1.05, 1.1, zinc, null, false);
      B.box(-6, 6.95, 2, 6.98, 0.12, 0.2, B.mat(0xc9a227, { metalness: 0.9, roughness: 0.25 }), null, false);
      for (let x = -5.5; x < 2; x += 1) B.box(x - 0.02, 6.96, x + 0.02, 6.99, 0.25, 1.0, B.mat(0x3e2616), null, false);
      // Beer taps, coffee machine, glasses.
      for (const [x, col] of [[-1.2, 0xc62828], [-0.9, 0x1565c0], [-0.6, 0xf9a825]]) {
        B.cyl(x, 7.55, 0.03, 1.1, 1.5, chrome, null, 10);
        B.box(x - 0.02, 7.4, x + 0.02, 7.58, 1.42, 1.46, chrome, null, false);
        B.box(x - 0.025, 7.5, x + 0.025, 7.56, 1.5, 1.68, B.mat(col, { roughness: 0.3 }), null, false);
      }
      B.box(-4.2, 11.3, -3.2, 11.9, 1.0, 1.55, chrome);
      B.box(-4.15, 11.28, -3.25, 11.3, 1.25, 1.45, dark, null, false);
      for (const x of [-3.95, -3.45]) B.cyl(x, 11.2, 0.04, 1.08, 1.16, dark, null, 10);
      const cups = [];
      for (let k = 0; k < 8; k++) cups.push({ x: -4.1 + (k % 4) * 0.25, y: 1.6, z: 11.45 + Math.floor(k / 4) * 0.2, sx: 0.035, sy: 0.05, sz: 0.035, c: 0xffffff });
      inst(B, pastryGeos().cyl, cups, { rough: 0.2 });
      // Back bar: cabinet, bottle shelves, mirror.
      B.box(-6, 11.2, 2, 12, 0, 1.0, wood, 'obst');
      B.box(-6, 11.2, 2, 12, 1.0, 1.03, zinc, null, false);
      const mirror = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.4), new THREE.MeshStandardMaterial({ color: 0xcfd8dc, metalness: 1, roughness: 0.05 }));
      mirror.position.set(-2, 2.15, 11.97); mirror.rotation.y = Math.PI;
      B.group.add(mirror);
      const bottles = [], necks = [];
      for (const y of [1.6, 2.15, 2.7]) {
        B.box(-6, 11.7, 2, 12, y - 0.03, y, B.mat(0x3e2616), null, false);
        for (let x = -5.8; x < 1.9; x += 0.17 + rand() * 0.05) {
          if (y === 1.6 && x > -4.4 && x < -3.0) continue;
          const c = rand.pick([0x1b5e20, 0x4a0e1c, 0xc9b037, 0x5d4037, 0x0d47a1, 0xeeeeee, 0x8d6e63, 0xd84315]);
          const hh = rand.range(0.24, 0.32);
          bottles.push({ x, y: y + hh / 2, z: 11.85, sx: 0.04, sy: hh, sz: 0.04, c });
          necks.push({ x, y: y + hh + 0.05, z: 11.85, sx: 0.014, sy: 0.1, sz: 0.014, c });
        }
      }
      inst(B, pastryGeos().cyl, bottles, { rough: 0.15, metal: 0.1 });
      inst(B, pastryGeos().cyl, necks, { rough: 0.15 });
      const lic = canvasTex(128, 96, (c, w, h) => { c.fillStyle = '#1a237e'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 18px Georgia'; c.textAlign = 'center'; c.fillText('LICENCE', w / 2, 44); c.font = 'bold 30px Georgia'; c.fillText('IV', w / 2, 80); });
      B.plane(1.6, 2.9, 11.95, 0.35, 0.26, Math.PI, new THREE.MeshStandardMaterial({ map: lic, roughness: 0.4 }));
      // On the zinc: hard-boiled eggs, peanuts, sugar, a newspaper.
      B.prop(propGroup(B, -5.3, 1.1, 7.5, 0, 0.12, (add) => {
        add(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6), chrome, 0, 0.12, 0);
        add(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 12), chrome, 0, 0.005, 0);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2, y = k < 4 ? 0.1 : 0.2;
          const e = add(new THREE.SphereGeometry(0.022, 10, 8), B.mat(0xfaf3e3, { roughness: 0.5 }), Math.cos(a) * 0.07, y, Math.sin(a) * 0.07);
          e.scale.y = 1.3;
        }
      }), { half: [0.1, 0.12, 0.1], mass: 0.9, name: 'le présentoir à œufs durs', color: 0xfaf3e3, data: { eggs: 8 },
        use: { label: 'Manger un œuf dur (1 €)', cond: (ps, p) => p.data.eggs > 0, act: (s, p) => {
          if (s.game.money < 1) { s.game.hud.toast('Le patron : « 1 € l’œuf, mon grand. »'); return; }
          p.data.eggs--; s.game.addMoney(-1); s.game.audio.cash();
          s.doAction('Vous écalez l’œuf sur le zinc…', 2, () => s.heal(6, 'Un œuf dur avec une pincée de sel (+6 santé).'));
        } } });
      for (const x of [-3.2, -0.2, 1.3]) {
        B.prop(propGroup(B, x, 1.1, 7.35, 0, 0.025, (add) => {
          add(new THREE.CylinderGeometry(0.07, 0.05, 0.05, 12), B.mat(0xffffff, { roughness: 0.2 }), 0, 0.025, 0);
          for (let k = 0; k < 6; k++) add(new THREE.SphereGeometry(0.014, 6, 4), B.mat(0xc8935a), rand.range(-0.03, 0.03), 0.05, rand.range(-0.03, 0.03));
        }), { half: [0.07, 0.025, 0.07], mass: 0.2, name: 'un bol de cacahuètes', fragile: true, color: 0xffffff,
          use: { label: 'Grignoter des cacahuètes', cond: (ps, p) => !p.data.eaten, act: (s, p) => { p.data.eaten = true; s.heal(2, 'Des cacahuètes salées. Ça donne soif (+2 santé).'); } } });
      }
      B.prop(propGroup(B, -2.2, 1.1, 7.6, 0.4, 0.01, (add) => {
        const t = canvasTex(128, 96, (c, w, h) => { c.fillStyle = '#f5f1e6'; c.fillRect(0, 0, w, h); c.fillStyle = '#0d47a1'; c.fillRect(0, 0, w, 22); c.fillStyle = '#fff'; c.font = 'bold 15px Georgia'; c.fillText('Le Progrès', 8, 16); c.fillStyle = '#333'; for (let k = 0; k < 7; k++) c.fillRect(8, 30 + k * 9, w - 16 - (k % 3) * 20, 4); });
        add(new THREE.BoxGeometry(0.3, 0.01, 0.22), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }), 0, 0.005, 0);
      }), { half: [0.15, 0.01, 0.11], mass: 0.2, name: 'le journal du jour', color: 0xf5f1e6,
        use: { label: 'Lire le journal', act: (s) => s.game.hud.toast(rand.pick(HEADLINES)) } });
      // Stools along the zinc.
      for (const x of [-5, -3.8, -2.6, -1.4, -0.2, 1.0]) chair(B, x, 6.45, 0x4e342e, 0);
      B.act({ x: -2, z: 6.2, r: 1.1, label: 'Commander au comptoir', act: (s) => menu(s, 'Au zinc', 'Le patron : « Qu’est-ce que je vous sers ? »', BAR_MENU, 'Le patron') });
      const t1 = B.till({ x: 0.6, z: 7.6, cash: [90, 260] });
      B.box(0.4, 7.45, 0.85, 7.8, 1.1, 1.28, dark);
      // Tabac counter and its lit cabinet.
      B.box(5.5, 2.8, 6.3, 6.2, 0, 1.05, wood, 'obst');
      B.box(5.45, 2.75, 6.35, 6.25, 1.05, 1.1, B.mat(0x8b1a1a, { roughness: 0.4 }), null, false);
      B.box(7.55, 2.6, 8, 6.4, 0.9, 2.75, B.mat(0x3e2723, { roughness: 0.5 }), null, false);
      B.box(7.52, 2.6, 7.55, 6.4, 0.9, 2.75, new THREE.MeshStandardMaterial({ color: 0x4e342e, emissive: 0xffe0b2, emissiveIntensity: 0.18 }), null, false);
      const packs = [];
      for (let lv = 0; lv < 6; lv++) {
        B.box(7.3, 2.6, 7.55, 6.4, 0.95 + lv * 0.3 - 0.02, 0.95 + lv * 0.3, B.mat(0xc9a227, { metalness: 0.7, roughness: 0.35 }), null, false);
        for (let k = 0; k < 19; k++) packs.push({ x: 7.45, y: 1.02 + lv * 0.3, z: 2.72 + k * 0.193, sx: 0.06, sy: 0.14, sz: 0.17, c: rand.pick([0xf5f5f5, 0x37474f, 0x1565c0, 0xb71c1c, 0x2e7d32, 0xd4af37, 0x6d4c41, 0x90a4ae]) });
      }
      inst(B, pastryGeos().box, packs, { rough: 0.45 });
      // Scratch cards fanned out on the counter, lottery slips.
      const cards = [];
      for (let k = 0; k < 14; k++) cards.push({ x: 5.75, y: 1.12 + (k % 2) * 0.002, z: 3.1 + k * 0.17, ry: rand.range(-0.2, 0.2), sx: 0.12, sy: 0.003, sz: 0.08, c: rand.pick([0xffeb3b, 0xe91e63, 0x00bcd4, 0x8bc34a, 0xff9800]) });
      inst(B, pastryGeos().box, cards, { cast: false });
      const t2 = B.till({ x: 5.9, z: 5.2, cash: [150, 420] });
      B.box(5.6, 5.0, 6.1, 5.4, 1.1, 1.28, dark);
      B.act({ x: 4.6, z: 3.6, r: 1.0, label: 'Acheter un jeu à gratter (2 €)', act: (s) => scratchCard(s) });
      B.act({ x: 4.6, z: 5.0, r: 1.0, label: 'Acheter Le Progrès (2 €)', act: (s) => {
        if (s.game.money < 2) { s.game.hud.toast('Le buraliste : « 2 €, le journal. »'); return; }
        s.game.addMoney(-2); s.game.audio.cash();
        s.game.hud.toast(rand.pick(HEADLINES));
        setTimeout(() => { if (s.current) revealPralines(s, 1, 'Les petites annonces du Progrès'); }, 2200);
      } });
      // PMU corner: TV, terminal, high tables.
      tv.canvas = document.createElement('canvas');
      tv.canvas.width = 512; tv.canvas.height = 288;
      tv.tex = new THREE.CanvasTexture(tv.canvas);
      tv.tex.colorSpace = THREE.SRGBColorSpace;
      drawRace(tv.canvas.getContext('2d'), R);
      B.box(-7.98, 3.3, -7.9, 5.3, 1.75, 2.95, dark, null, false);
      B.plane(-7.89, 2.35, 4.3, 1.9, 1.07, Math.PI / 2, glowMat(tv.tex, 1.0));
      B.box(-7.6, 6.0, -7.0, 6.5, 0, 1.3, B.mat(0x1b5e20, { roughness: 0.4 }), 'obst');
      B.box(-7.6, 5.98, -7.0, 6.0, 0.95, 1.25, B.mat(0x111111, { emissive: 0x2e7d32, emissiveIntensity: 0.6 }), null, false);
      B.act({ x: -6.6, z: 5.4, r: 1.0, label: `Parier sur la course (PMU, ${STAKE} €)`, act: (s) => {
        const g = s.game;
        if (R.state !== 'idle' || R.t < 2) { g.hud.toast('Les paris sont fermés : la course est en cours.'); return; }
        if (R.bet) { g.hud.toast(`Vous avez déjà joué le n° ${R.bet.horse + 1}. Regardez la télé !`); return; }
        g.hud.shop('PMU · Prix de la Praline Rose', `Mise ${STAKE} € sur le gagnant. Départ dans ${Math.ceil(R.t)} s.`, HORSES.map((h, i) => ({
          label: `n° ${i + 1} ${h.n} (cote ${h.odds})`, price: STAKE,
          action: () => {
            if (g.money < STAKE) { g.hud.toast('Pas assez d’argent.'); g.audio.fail(); return false; }
            g.addMoney(-STAKE); g.audio.cash(); g.hud.closeShop();
            R.bet = { horse: i, stake: STAKE };
            g.hud.toast(`Ticket validé : n° ${i + 1}, ${h.n}. Gain possible : ${STAKE * h.odds} €.`);
            return true;
          },
        })));
      } });
      B.act({ x: -6.6, z: 3.4, r: 1.0, label: 'Regarder la course', act: (s) => s.game.hud.toast(R.state === 'race' ? 'Les chevaux sont dans la dernière ligne droite… les habitués hurlent.' : R.state === 'result' ? `Arrivée : ${HORSES[R.winner].n}.` : `Prochain départ dans ${Math.ceil(R.t)} s. Favori : Praline Express.`) });
      for (const [x, z] of [[-4.5, 3.2], [-2.3, 4.6]]) {
        B.cyl(x, z, 0.05, 0, 1.05, dark, 'obst', 10);
        B.cyl(x, z, 0.3, 0, 0.03, dark, null, 18);
        B.cyl(x, z, 0.32, 1.05, 1.09, B.mat(0x5a3a22, { roughness: 0.4 }), null, 20);
        B.prop(propGroup(B, x + 0.1, 1.09, z, 0, 0.07, (add) => {
          add(new THREE.CylinderGeometry(0.035, 0.03, 0.14, 12), new THREE.MeshStandardMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.8, roughness: 0.1 }), 0, 0.07, 0);
          add(new THREE.CylinderGeometry(0.036, 0.035, 0.025, 12), B.mat(0xfffbf0, { roughness: 0.9 }), 0, 0.15, 0);
        }), { half: [0.036, 0.08, 0.036], mass: 0.3, name: 'un demi', fragile: true, color: 0xf2c14e,
          use: { label: 'Finir le demi', cond: (ps, p) => !p.data.empty, act: (s, p) => { p.data.empty = true; s.doAction('Glou glou…', 1.5, () => { s.game.cam.drunk = Math.max(s.game.cam.drunk || 0, 10); s.game.hud.toast('« Hé, c’était mon demi ! » proteste un habitué.'); }, { sound: () => s.game.audio.gulp() }); } } });
      }
      // Two small tables by the window.
      for (const x of [-6.2, -3.9]) {
        table(B, x, 1.5, 0x5a3a22, 0x222222, 0.9, 0.9);
        chair(B, x + 0.45, 1.15, 0x4e342e, -1);
        chair(B, x + 0.45, 2.75, 0x4e342e, 1);
      }
      // Pinball machine.
      B.box(2.65, 1.1, 3.45, 2.55, 0, 0.85, dark, 'obst');
      for (const [x, z] of [[2.7, 1.15], [3.4, 1.15], [2.7, 2.5], [3.4, 2.5]]) B.box(x - 0.03, z - 0.03, x + 0.03, z + 0.03, 0, 0.6, chrome, null, false);
      const pf = canvasTex(128, 256, (c, w, h) => {
        c.fillStyle = '#1a237e'; c.fillRect(0, 0, w, h);
        for (let k = 0; k < 9; k++) { c.fillStyle = ['#ff4081', '#ffeb3b', '#00e5ff', '#76ff03'][k % 4]; c.beginPath(); c.arc(20 + (k * 37) % 90, 30 + k * 22, 9, 0, Math.PI * 2); c.fill(); }
        c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.moveTo(20, 240); c.lineTo(55, 225); c.moveTo(108, 240); c.lineTo(73, 225); c.stroke();
      });
      const play = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 1.4), glowMat(pf, 0.5));
      play.rotation.x = -Math.PI / 2 + 0.12; play.position.set(3.05, 0.92, 1.85);
      B.group.add(play);
      const bg = canvasTex(256, 192, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#d500f9'); gr.addColorStop(1, '#ff4081');
        c.fillStyle = gr; c.fillRect(0, 0, w, h);
        c.fillStyle = '#ffeb3b'; c.font = 'bold 34px Impact, Helvetica'; c.textAlign = 'center';
        c.fillText('PRALINE', w / 2, 70); c.fillText('BALL', w / 2, 112);
        c.fillStyle = '#fff'; c.font = '16px Helvetica'; c.fillText('★ MULTIBILLE ★', w / 2, 150);
      });
      B.box(2.62, 1.0, 3.48, 1.12, 0.85, 1.75, dark, null, false);
      B.pinMat = glowMat(bg, 0.6);
      B.plane(3.05, 1.35, 1.13, 0.76, 0.6, Math.PI, B.pinMat);
      B.act({ x: 3.05, z: 3.2, r: 0.9, label: 'Jouer au flipper (1 €)', act: (s) => pinball(s, B) });
      // Newspaper rack by the door.
      B.box(-3.3, 0.35, -2.3, 0.75, 0, 1.2, B.mat(0x424242, { metalness: 0.5 }), 'obst');
      const mags = [];
      for (let lv = 0; lv < 3; lv++) for (let k = 0; k < 4; k++) mags.push({ x: -3.18 + k * 0.25, y: 0.45 + lv * 0.33, z: 0.8, rx: -0.25, sx: 0.21, sy: 0.28, sz: 0.01, c: rand.pick([0xffffff, 0xffeb3b, 0xe53935, 0x1e88e5, 0x212121]) });
      inst(B, pastryGeos().box, mags, { cast: false });
      B.act({ x: -2.8, z: 1.4, r: 0.9, label: 'Feuilleter les journaux', act: (s) => s.game.hud.toast(rand.pick(HEADLINES)) });
      // Ceiling fans and wall decor.
      B.fans = [];
      for (const [x, z] of [[-3.5, 3.5], [2.5, 4.5]]) {
        B.cyl(x, z, 0.015, B.H - 0.5, B.H, dark, null, 6);
        const f = new THREE.Group();
        for (let k = 0; k < 4; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.01, 0.12), wood); bl.position.x = 0.4; const pv = new THREE.Group(); pv.rotation.y = (k / 4) * Math.PI * 2; pv.add(bl); f.add(pv); }
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 12), B.mat(0xc9a227, { metalness: 0.8 }));
        f.add(hub);
        f.position.set(x, B.H - 0.52, z);
        B.group.add(f);
        B.fans.push(f);
      }
      const photo = (z, seed) => {
        const t = canvasTex(160, 112, (c, w, h) => {
          c.fillStyle = '#d7ccc8'; c.fillRect(0, 0, w, h);
          c.fillStyle = '#6d8b5a'; c.fillRect(0, h * 0.55, w, h);
          c.fillStyle = '#3e2723'; c.beginPath(); c.ellipse(70 + seed * 10, 64, 34, 14, 0, 0, Math.PI * 2); c.fill();
          c.beginPath(); c.ellipse(108 + seed * 10, 52, 12, 7, -0.6, 0, Math.PI * 2); c.fill();
          c.fillStyle = ['#e0559a', '#1e88e5', '#fbc02d'][seed % 3]; c.beginPath(); c.arc(66 + seed * 10, 46, 8, 0, Math.PI * 2); c.fill();
        });
        B.plane(7.97, 2.3, z, 0.6, 0.42, -Math.PI / 2, B.mat(0x3e2616));
        B.plane(7.96, 2.3, z, 0.52, 0.36, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
      };
      photo(0.9, 0); photo(1.8, 1);
      const scarf = canvasTex(256, 48, (c, w, h) => { for (let k = 0; k < 8; k++) { c.fillStyle = k % 2 ? '#1565c0' : '#e53935'; c.fillRect(k * 32, 0, 32, h); } c.fillStyle = '#fff'; c.font = 'bold 22px Helvetica'; c.textAlign = 'center'; c.fillText('ALLEZ LYON', w / 2, 32); });
      B.plane(-2, 2.95, 11.96, 2.2, 0.32, Math.PI, new THREE.MeshStandardMaterial({ map: scarf, roughness: 0.9, side: THREE.DoubleSide }));
      // Toilets at the back right.
      toilets(B, { x0: 4, x1: 8, z0: 9, z1: 12 }, { z: 8, x0: 5, x1: 6 }, { stalls: [{ x: 6.8 }], staff: 'Le patron', code: '1977', sinks: 1, sinkWall: 'west' });
      B.wallZ(3, 8, 12, B.mat(0xe9dcc0));
      // People.
      B.npc('cashier', -0.5, 8.7, Math.PI, { till: t1, name: 'Dédé, le patron', outfit: { top: 0xffffff, bottom: 0x212121, jacket: null, bag: null, legs: 'pants', hat: null, beard: false, stubble: true, hairStyle: 'bald' } });
      B.npc('cashier', 7.1, 4.4, -Math.PI / 2, { till: t2, name: 'Le buraliste', outfit: { top: 0x37474f, bottom: 0x212121, jacket: 0x5d4037, bag: null, legs: 'pants', hat: null } });
      B.npc('customer', -3.8, 6.45, 0, { sit: true });
      B.npc('customer', -1.4, 6.45, 0, { sit: true });
      B.npc('regular', -5.4, 3.4, -Math.PI / 2, { anim: 'look', name: 'Un turfiste' });
      B.npc('regular', -5.2, 4.9, -Math.PI / 2 - 0.4, { anim: 'talk', name: 'Un habitué' });
      B.npc('regular', -2.0, 5.2, -Math.PI * 0.75, { anim: 'talk', name: 'Une habituée', outfit: { female: true } });
      B.npc('customer', 4.3, 4.3, Math.PI / 2);
      for (const [x, z] of [[4.3, 4.3], [-1.0, 3.0], [0.8, 5.4], [-4.6, 5.6], [1.6, 2.4]]) B.spot(x, z);
      B.light(-3.5, 3.5, 0xffd9a8, 26); B.light(-1.5, 9.4, 0xffe0b0, 22); B.light(4.5, 4.5, 0xffe7c4, 22);
    },
  };
}

// ---- Gym ------------------------------------------------------------------------
const GYM_MENU = [
  { label: 'Pass journée (toutes les machines)', price: 8, act: (s) => { s.flags.gymPass = s.game.time; s.game.hud.toast('Jess : « C’est parti ! Vestiaires au fond, serviettes à l’accueil. »'); } },
  { label: 'Shake protéiné vanille-praline', price: 4, heal: 20, drink: true },
  { label: 'Barre de céréales', price: 2, heal: 10 },
  { label: 'Boisson isotonique', price: 2, stamina: true, drink: true, msg: 'Goût « fruits rouges » très chimique. Endurance au maximum.' },
  { label: 'Location de serviette', price: 1, msg: 'Une serviette propre sur l’épaule : vous avez l’air d’un habitué.' },
];

function hasPass(s) {
  if (s.flags.gymPass !== undefined && s.game.time - s.flags.gymPass < 900) return true;
  s.game.hud.toast('Kévin, le coach : « Le pass journée d’abord, champion ! C’est à l’accueil. »');
  s.game.audio.fail();
  return false;
}

function train(s, gain, what) {
  const st = s.game.stats;
  const before = st.fitness || 0;
  st.fitness = Math.min(100, before + Math.max(0.3, gain * (1 - before / 130)));
  s.game.player.stamina = Math.max(0.1, s.game.player.stamina - 0.35);
  const f = Math.round(st.fitness);
  s.game.hud.toast(`${what} Forme ${f}/100${f >= 100 ? ' : condition physique maximale !' : ' : vous courez plus longtemps et frappez plus fort.'}`);
}

function rubberTexture() {
  const t = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#232527'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 900; k++) { c.fillStyle = rand.pick(['#3a3d40', '#1a1b1c', '#2f6f8f', '#8a8f94']); c.fillRect(rand() * w, rand() * h, 2, 2); }
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 2; c.strokeRect(0, 0, w, h);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function beltTexture() {
  const t = canvasTex(64, 128, (c, w, h) => { c.fillStyle = '#161718'; c.fillRect(0, 0, w, h); c.fillStyle = '#2a2c2e'; for (let y = 0; y < h; y += 8) c.fillRect(0, y, w, 2); });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function dumbbell(B, x, y, z, kg, rot = 0) {
  const m = B.mat(0x1c1c1c, { roughness: 0.45 }), steel = B.mat(0xb0b6ba, { metalness: 0.9, roughness: 0.3 });
  const r = 0.05 + kg * 0.002;
  return B.prop(propGroup(B, x, y, z, rot, r, (add) => {
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 8), steel, 0, r, 0).rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(r, r, 0.07, 6), m, s * 0.15, r, 0).rotation.z = Math.PI / 2;
  }), { half: [0.2, r, r], mass: kg, name: `un haltère de ${kg} kg`, color: 0x1c1c1c,
    use: { label: `Faire des curls (${kg} kg)`, act: (s) => {
      if (!hasPass(s)) return;
      s.doAction(`Curls à ${kg} kg…`, 4, () => train(s, 1 + kg / 20, 'Les biceps brûlent.'), { anim: 'lift' });
    } } });
}

function salleDeSport() {
  return {
    id: 'fitness', brand: 'fitness', size: [18, 16], height: 4, generic: 'fitness',
    welcome: 'Musique à fond, odeur de caoutchouc et miroirs partout : la salle de sport du quartier.',
    update(s, dt) {
      const B = s.current.B;
      // The punching bag swings on its chain.
      const bag = B.bag;
      if (bag) {
        bag.vx += (-bag.ax * 14 - bag.vx * 1.6) * dt; bag.vz += (-bag.az * 14 - bag.vz * 1.6) * dt;
        bag.ax += bag.vx * dt; bag.az += bag.vz * dt;
        bag.pivot.rotation.set(bag.az, 0, -bag.ax);
      }
      if (B.treadOn !== undefined && B.belts) B.belts[B.treadOn].map.offset.y -= dt * 2.2;
      if (B.bikeOn !== undefined && B.cranks) B.cranks[B.bikeOn].rotation.x += dt * 9;
    },
    build(B) {
      B.shell({ floor: rubberTexture(), floorTile: 3, floorRough: 0.95, wall: 0x59606a, frame: 0x111111, ceiling: 0x3a3d42 });
      const black = B.mat(0x161616, { roughness: 0.5 }), steel = B.mat(0xb0b6ba, { metalness: 0.9, roughness: 0.3 }), yellow = B.mat(0xffc400, { roughness: 0.5 });
      const pad = B.mat(0x202020, { roughness: 0.7 }), red = B.mat(0xc62828, { roughness: 0.5 });
      // Yellow stripe and the big slogan.
      B.box(-9, 0.3, -8.97, 16, 2.7, 2.85, yellow, null, false);
      B.box(8.97, 0.3, 9, 16, 2.7, 2.85, yellow, null, false);
      B.box(-9, 15.97, 9, 16, 2.7, 2.85, yellow, null, false);
      const slogan = canvasTex(1024, 96, (c, w, h) => { c.fillStyle = '#59606a'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffc400'; c.font = 'bold 64px Impact, Helvetica'; c.textAlign = 'center'; c.fillText('NO PAIN · NO PRALINE', w / 2, 72); });
      B.plane(-8.96, 3.35, 8, 9, 0.85, Math.PI / 2, new THREE.MeshStandardMaterial({ map: slogan, roughness: 0.8 }));
      // Mirrors.
      const mirrorM = new THREE.MeshStandardMaterial({ color: 0xd5dde2, metalness: 1, roughness: 0.04 });
      const mL = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.1), mirrorM);
      mL.position.set(-8.97, 1.35, 9.5); mL.rotation.y = Math.PI / 2; B.group.add(mL);
      const mR = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.5), mirrorM);
      mR.position.set(8.97, 1.95, 8); mR.rotation.y = -Math.PI / 2; B.group.add(mR);
      // Reception desk, shake fridge, supplements.
      B.box(4.5, 1.8, 7.5, 2.6, 0, 1.1, B.mat(0xfafafa, { roughness: 0.3 }), 'obst');
      B.box(4.45, 1.75, 7.55, 2.65, 1.1, 1.15, black, null, false);
      B.box(4.5, 1.77, 7.5, 1.8, 0.2, 0.9, yellow, null, false);
      const logo = canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#111'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffc400'; c.font = 'bold 34px Impact, Helvetica'; c.textAlign = 'center'; c.fillText('GYM', w / 2, 46); });
      B.plane(6, 0.6, 1.765, 1.2, 0.3, Math.PI, glowMat(logo, 0.6));
      B.box(5.9, 2.2, 6.5, 2.5, 1.15, 1.45, B.mat(0x111111, { emissive: 0x263238, emissiveIntensity: 0.6 }), null, false);
      const t1 = B.till({ x: 6.2, z: 2.3, cash: [60, 200] });
      B.box(7.4, 3.3, 8.95, 4.0, 0, 2.0, B.mat(0x263238, { metalness: 0.5 }), 'obst');
      B.plane(8.17, 1.05, 3.29, 1.4, 1.75, Math.PI, new THREE.MeshStandardMaterial({ color: 0xbfe7ff, emissive: 0x80d8ff, emissiveIntensity: 0.5, transparent: true, opacity: 0.6 }));
      const shakes = [];
      for (let lv = 0; lv < 4; lv++) for (let k = 0; k < 6; k++) shakes.push({ x: 7.6 + k * 0.22, y: 0.35 + lv * 0.42, z: 3.6, sx: 0.04, sy: 0.18, sz: 0.04, c: rand.pick([0xffffff, 0xffeb3b, 0xe0559a, 0x4fc3f7]) });
      inst(B, pastryGeos().cyl, shakes, { rough: 0.3 });
      const tubs = [];
      for (let k = 0; k < 7; k++) tubs.push({ x: 4.7 + k * 0.4, y: 1.27, z: 2.45, sx: 0.09, sy: 0.24, sz: 0.09, c: rand.pick([0x111111, 0xd32f2f, 0x1565c0, 0xffffff]) });
      inst(B, pastryGeos().cyl, tubs, { rough: 0.35 });
      B.act({ x: 6, z: 1.1, r: 1.1, label: 'Accueil : pass journée, boissons', act: (s) => menu(s, 'Accueil de la salle', 'Jess : « Salut ! Tu viens t’entraîner ? »', GYM_MENU, 'Jess') });
      // Treadmills facing the window.
      const belt0 = beltTexture();
      B.belts = [];
      [-7.6, -5.8, -4.0, -2.2].forEach((x, i) => {
        B.box(x - 0.42, 1.0, x + 0.42, 2.9, 0, 0.14, black, null);
        B.box(x - 0.44, 1.0, x - 0.36, 2.9, 0.14, 0.2, B.mat(0x9e9e9e, { metalness: 0.6 }), null, false);
        B.box(x + 0.36, 1.0, x + 0.44, 2.9, 0.14, 0.2, B.mat(0x9e9e9e, { metalness: 0.6 }), null, false);
        const bt = belt0.clone(); bt.needsUpdate = true; bt.repeat.set(1, 4);
        const belt = hplane(B, x, 0.145, 1.95, 0.7, 1.85, new THREE.MeshStandardMaterial({ map: bt, roughness: 0.9 }));
        B.belts.push(belt.material);
        for (const s of [-1, 1]) B.box(x + s * 0.4 - 0.03, 1.0, x + s * 0.4 + 0.03, 1.1, 0.14, 1.3, steel, null, false);
        B.box(x - 0.42, 0.95, x + 0.42, 1.15, 1.2, 1.4, black, null, false);
        B.box(x - 0.25, 0.94, x + 0.25, 0.96, 1.25, 1.38, B.mat(0x111111, { emissive: 0x00e5ff, emissiveIntensity: 0.6 }), null, false);
        B.act({ x: x + 0.75, z: 2.3, r: 0.9, label: 'Courir sur le tapis', act: (s) => {
          if (!hasPass(s)) return;
          const back = onMachine(s, x, 2.1, Math.PI);
          B.treadOn = i;
          s.doAction('Course sur le tapis : 12 km/h…', 7, () => { B.treadOn = undefined; back(); train(s, 3, 'Bonne séance de course !'); s.game.player.stamina = 0.15; },
            { anim: 'run', speed: 5, y: 0.15, heading: Math.PI, sound: () => s.game.audio.noiseBurst(7, 220, 0.06, 0.5), tick: (dt, k) => { if (k > 0.98) B.treadOn = undefined; } });
        } });
      });
      // Spinning bikes.
      B.cranks = [];
      [-7.6, -5.8, -4.0].forEach((x, i) => {
        const z = 4.8;
        B.box(x - 0.08, z - 0.55, x + 0.08, z + 0.55, 0, 0.08, black, null);
        B.box(x - 0.05, z - 0.05, x + 0.05, z + 0.4, 0.08, 0.75, B.mat(0xd32f2f, { metalness: 0.3 }), null, false);
        B.box(x - 0.13, z + 0.25, x + 0.13, z + 0.5, 0.75, 0.82, pad, null, false);
        B.box(x - 0.04, z - 0.5, x + 0.04, z - 0.42, 0.08, 1.05, steel, null, false);
        B.box(x - 0.25, z - 0.55, x + 0.25, z - 0.45, 1.02, 1.07, black, null, false);
        const fw = B.cyl(x, z - 0.3, 0.24, 0.32, 0.36, B.mat(0x9e9e9e, { metalness: 0.8 }), null, 24);
        fw.rotation.z = Math.PI / 2; fw.position.y = 0.34;
        const crank = new THREE.Group();
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.03), steel);
        crank.add(arm);
        for (const s of [-1, 1]) { const pd = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.06), black); pd.position.set(s * 0.06, s * 0.15, 0); crank.add(pd); }
        crank.position.set(x, 0.36, z + 0.05);
        B.group.add(crank);
        B.cranks.push(crank);
        B.act({ x: x + 0.7, z, r: 0.85, label: 'Pédaler', act: (s) => {
          if (!hasPass(s)) return;
          const back = onMachine(s, x, z + 0.35, Math.PI);
          B.bikeOn = i;
          s.doAction('Spinning : on monte la résistance !', 6, () => { B.bikeOn = undefined; back(); train(s, 2.5, 'Les cuisses chauffent.'); }, { anim: 'sit', y: 0.36, heading: Math.PI });
        } });
      });
      // Punching bag.
      const pivot = new THREE.Group();
      pivot.position.set(-6.5, B.H, 8.3);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.95, 6), steel);
      chain.position.y = -0.98; pivot.add(chain);
      const bagMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.0, 20), red);
      bagMesh.position.y = -2.45; bagMesh.castShadow = true; pivot.add(bagMesh);
      for (const y of [-1.98, -2.92]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.06, 20), black); cap.position.y = y; pivot.add(cap); }
      B.group.add(pivot);
      B.bag = { pivot, ax: 0, az: 0, vx: 0, vz: 0 };
      B.solid(-7, 8, -6, 9);
      B.act({ x: -6.5, z: 7.3, r: 0.9, label: 'Boxer le sac de frappe', act: (s) => {
        if (!hasPass(s)) return;
        let hits = 0, n = 0;
        const g = s.game;
        const punch = () => s.doMeter(`Sac de frappe : coup ${n + 1}/5 (${hits} parfaits)`, 1.2 + n * 0.08, [0.6, 0.72], (res) => {
          n++;
          const k = res === 'parfait' ? 1.3 : 0.45;
          if (res === 'parfait') hits++;
          B.bag.vz += k; B.bag.vx += rand.range(-0.3, 0.3);
          g.audio.punch(); g.cam.shake = res === 'parfait' ? 0.12 : 0.04;
          if (n < 5) { punch(); return; }
          train(s, 1 + hits, hits >= 4 ? 'Quel crochet ! Kévin siffle d’admiration.' : 'Pas mal, continuez.');
        }, { anim: 'box', heading: 0 });
        punch();
      } });
      // Boxing gloves on a hook.
      for (const dz of [0, 0.25]) B.prop(propGroup(B, -8.7, 1.6, 6.6 + dz, 0, 0.09, (add) => {
        add(new THREE.SphereGeometry(0.09, 12, 10), red, 0, 0.09, 0).scale.set(1, 1.15, 1.3);
        add(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 12), B.mat(0xffffff), 0, 0.0, 0);
      }), { half: [0.09, 0.1, 0.12], mass: 0.4, name: 'un gant de boxe', color: 0xc62828 });
      B.box(-8.98, 6.5, -8.9, 7.0, 1.7, 1.75, steel, null, false);
      // Dumbbell rack and benches on the right.
      B.box(7.9, 5.5, 8.9, 10.5, 0, 0.5, black, 'obst');
      B.box(7.9, 5.5, 8.9, 10.5, 0.5, 0.55, steel, null, false);
      B.box(8.4, 5.5, 8.9, 10.5, 0.55, 0.95, black, null, false);
      B.box(8.4, 5.5, 8.9, 10.5, 0.95, 1.0, steel, null, false);
      const kgs = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22];
      kgs.forEach((kg, i) => {
        const z = 5.8 + i * 0.47;
        if (i % 3 === 0) dumbbell(B, 8.2, 0.55, z, kg, Math.PI / 2);
        else {
          const r = 0.05 + kg * 0.002;
          inst(B, pastryGeos().cyl, [-1, 1].map((sd) => ({ x: 8.2, y: 0.55 + r, z: z + sd * 0.15, rx: Math.PI / 2, sx: r, sy: 0.07, sz: r, c: 0x1c1c1c })), { rough: 0.45 });
        }
        const r2 = 0.05 + (kg + 10) * 0.002;
        inst(B, pastryGeos().cyl, [-1, 1].map((sd) => ({ x: 8.65, y: 1.0 + r2, z: z + sd * 0.15, rx: Math.PI / 2, sx: r2, sy: 0.07, sz: r2, c: 0x1c1c1c })), { rough: 0.45 });
      });
      for (const z of [6.6, 8.9]) {
        B.prop(propGroup(B, 6.0, 0, z, 0, 0.23, (add) => {
          add(new THREE.BoxGeometry(0.32, 0.08, 1.2), pad, 0, 0.42, 0);
          add(new THREE.BoxGeometry(0.06, 0.38, 0.06), steel, 0, 0.19, -0.45);
          add(new THREE.BoxGeometry(0.06, 0.38, 0.06), steel, 0, 0.19, 0.45);
          add(new THREE.BoxGeometry(0.4, 0.04, 0.06), steel, 0, 0.02, -0.45);
          add(new THREE.BoxGeometry(0.4, 0.04, 0.06), steel, 0, 0.02, 0.45);
        }), { half: [0.2, 0.23, 0.6], mass: 22, name: 'un banc de musculation', color: 0x202020,
          use: { label: 'S’asseoir sur le banc', act: (s, p) => s.sitAt(p.obj.position.x, p.obj.position.z, -Math.PI / 2) } });
      }
      // Two bench press stations.
      const bars = [];
      [1.0, 3.8].forEach((x, i) => {
        B.box(x - 0.16, 9.9, x + 0.16, 11.2, 0.42, 0.5, pad, null);
        for (const z of [10.0, 11.1]) B.box(x - 0.05, z - 0.04, x + 0.05, z + 0.04, 0, 0.42, steel, null, false);
        for (const s of [-1, 1]) { B.box(x + s * 0.55 - 0.04, 11.3, x + s * 0.55 + 0.04, 11.4, 0, 1.25, steel, null, false); B.box(x + s * 0.55 - 0.06, 11.25, x + s * 0.55 + 0.06, 11.32, 1.05, 1.1, steel, null, false); }
        B.solid(x - 0.6, 11.3, x + 0.6, 11.4);
        const bar = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.8, 8), steel);
        rod.rotation.z = Math.PI / 2; bar.add(rod);
        for (const s of [-1, 1]) for (const [dx, r] of [[0.62, 0.22], [0.68, 0.17]]) { const pl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.045, 20), black); pl.rotation.z = Math.PI / 2; pl.position.x = s * dx; bar.add(pl); }
        bar.position.set(x, 1.12, 11.2);
        B.group.add(bar);
        bars.push(bar);
        B.act({ x: x + 0.75, z: 10.5, r: 0.9, label: 'Développé couché', act: (s) => {
          if (!hasPass(s)) return;
          const back = onMachine(s, x, 9.6, Math.PI);
          let good = 0, n = 0;
          const rep = () => s.doMeter(`Développé couché : série ${n + 1}/3`, 0.85 + n * 0.12, [0.55, 0.68], (res) => {
            n++;
            if (res === 'parfait') good++;
            bar.position.y = 1.12;
            if (n < 3) { rep(); return; }
            back();
            if (!good) { s.game.player.hurt(4); s.game.hud.toast('La barre vous retombe sur le torse. Kévin vient vous aider, un peu gêné.'); return; }
            train(s, 1.5 + good * 1.2, good === 3 ? 'Trois séries parfaites !' : 'Ça pousse.');
          }, { anim: 'bench', y: 0.42, heading: Math.PI });
          rep();
        } });
      });
      B.bars = bars;
      // Pull-up rack.
      for (const [x, z] of [[-1.7, 12.8], [-0.3, 12.8], [-1.7, 14.2], [-0.3, 14.2]]) B.box(x - 0.04, z - 0.04, x + 0.04, z + 0.04, 0, 2.5, black, null, false);
      B.box(-1.75, 12.76, -0.25, 12.84, 2.4, 2.46, steel, null, false);
      B.box(-1.75, 14.16, -0.25, 14.24, 2.4, 2.46, black, null, false);
      B.solid(-2, 12, -1, 13); B.solid(-1, 12, 0, 13);
      B.act({ x: -1.0, z: 11.9, r: 0.9, label: 'Faire des tractions', act: (s) => {
        if (!hasPass(s)) return;
        const back = onMachine(s, -1.0, 12.8, Math.PI);
        let good = 0, n = 0;
        const rep = () => s.doMeter(`Tractions : ${n + 1}/3`, 0.95 + n * 0.1, [0.6, 0.71], (res) => {
          n++;
          if (res === 'parfait') good++;
          if (n < 3) { rep(); return; }
          back();
          train(s, 1 + good * 1.3, good ? 'Le menton passe la barre !' : 'Vous restez pendu comme un jambon.');
        }, { anim: 'pullup', y: 0.32, heading: Math.PI });
        rep();
      } });
      // Mat area: mats, swiss balls, kettlebells.
      const mats = [];
      for (let k = 0; k < 4; k++) mats.push({ x: -7.6 + k * 1.1, y: 0.01, z: 13.6, sx: 0.65, sy: 0.012, sz: 1.8, c: [0x7e57c2, 0x26a69a, 0x5c6bc0, 0xef5350][k] });
      inst(B, pastryGeos().box, mats, { cast: false });
      for (const [x, z, col] of [[-7.8, 11.6, 0x29b6f6], [-6.9, 11.4, 0xef5350], [-4.0, 15.2, 0x9ccc65]]) {
        B.prop(propGroup(B, x, 0, z, 0, 0.32, (add) => { add(new THREE.SphereGeometry(0.32, 20, 14), B.mat(col, { roughness: 0.35 }), 0, 0.32, 0); }), { half: [0.32, 0.32, 0.32], mass: 1.2, name: 'un ballon de gym', color: col,
          use: { label: 'Faire des abdos sur le ballon', act: (s, p) => {
            if (!hasPass(s)) return;
            const back = onMachine(s, p.obj.position.x, p.obj.position.z, rand() * 6);
            s.doAction('Abdos sur le ballon…', 4, () => { back(); train(s, 1, 'Les abdos se dessinent (un peu).'); }, { anim: 'sit', y: 0.2 });
          } } });
      }
      for (const [x, z, kg] of [[-3.2, 12.4, 8], [-3.0, 12.9, 12], [-3.3, 13.4, 16], [-3.1, 13.9, 24]]) {
        const r = 0.08 + kg * 0.003;
        B.prop(propGroup(B, x, 0, z, 0, r * 1.2, (add) => {
          add(new THREE.SphereGeometry(r, 14, 10), B.mat(0x1c1c1c, { roughness: 0.5 }), 0, r, 0);
          add(new THREE.TorusGeometry(r * 0.55, 0.018, 6, 14, Math.PI), B.mat(0x1c1c1c, { roughness: 0.5 }), 0, r * 1.75, 0);
        }), { half: [r, r * 1.2, r], mass: kg, name: `une kettlebell de ${kg} kg`, color: 0x1c1c1c,
          use: { label: `Swings avec la kettlebell (${kg} kg)`, act: (s) => { if (!hasPass(s)) return; s.doAction('Kettlebell swings…', 4, () => train(s, 1 + kg / 16, 'Le dos et les fessiers remercient.'), { anim: 'work' }); } } });
      }
      const wod = textBoard(['10 min de tapis', '3 x 10 développé couché', '5 coups de sac (parfaits !)', '3 tractions', 'Étirements + shake praline'], { w: 512, h: 360, bg: '#fafafa', fg: '#263238', title: 'WOD DU JOUR', titleColor: '#c62828', font: 24 });
      B.plane(-5, 1.9, 15.96, 2.2, 1.5, Math.PI, new THREE.MeshStandardMaterial({ map: wod, roughness: 0.4 }));
      B.act({ x: -5, z: 15.0, r: 1.0, label: 'Lire le programme du jour', act: (s) => s.game.hud.toast(`Le WOD : tapis, développé couché, sac de frappe et tractions. Votre forme : ${Math.round(s.game.stats.fitness || 0)}/100.`) });
      // Water fountain.
      B.box(1.2, 15.7, 1.8, 16, 0.85, 1.05, B.mat(0xeceff1, { metalness: 0.6, roughness: 0.3 }), null, false);
      B.box(1.4, 15.8, 1.6, 16, 0, 0.85, B.mat(0x90a4ae, { metalness: 0.6 }), null, false);
      B.act({ x: 1.5, z: 15.0, r: 0.9, label: 'Boire à la fontaine', act: (s) => s.doAction('Glou glou…', 1.5, () => { s.game.player.stamina = 1; s.game.hud.toast('De l’eau fraîche. Endurance au maximum.'); }, { sound: () => s.game.audio.gulp(), heading: 0 }) });
      // Locker room at the back right.
      const wallM = B.mat(0x59606a, { roughness: 0.85 });
      B.wallX(12, 3, 9, wallM, [[6, 7]]);
      B.wallZ(3, 13, 16, wallM);
      const lockTex = canvasTex(256, 256, (c, w, h) => {
        c.fillStyle = '#546e7a'; c.fillRect(0, 0, w, h);
        for (let k = 0; k < 4; k++) {
          const x = k * 64;
          c.fillStyle = '#607d8b'; c.fillRect(x + 3, 4, 58, h - 8);
          c.fillStyle = '#37474f'; for (let v = 0; v < 5; v++) c.fillRect(x + 16, 20 + v * 8, 32, 3);
          c.fillStyle = '#eceff1'; c.fillRect(x + 24, 120, 16, 10);
          c.fillStyle = '#263238'; c.font = 'bold 12px monospace'; c.fillText(String(11 + k), x + 25, 129);
          c.fillStyle = '#cfd8dc'; c.fillRect(x + 50, 150, 6, 20);
        }
      });
      lockTex.wrapS = THREE.RepeatWrapping; lockTex.repeat.set(1.25, 1);
      B.box(3.6, 15.45, 8.3, 16, 0, 2.0, B.mat(0x546e7a), 'obst');
      B.plane(5.95, 1.0, 15.44, 4.7, 2.0, Math.PI, new THREE.MeshStandardMaterial({ map: lockTex, roughness: 0.5, metalness: 0.3 }));
      B.box(4.4, 13.7, 7.4, 14.0, 0.4, 0.46, B.mat(0x8d6e63, { roughness: 0.6 }), null, false);
      for (const x of [4.6, 7.2]) B.box(x - 0.04, 13.8, x + 0.04, 13.9, 0, 0.4, steel, null, false);
      const LOCKERS = [
        { x: 4.5, find: (s) => { const e = rand.int(5, 25); s.game.addMoney(e); s.game.audio.cash(); s.game.hud.toast(`Un casier mal fermé : ${e} € dans un portefeuille. Pas très sportif…`); } },
        { x: 6.0, find: (s) => s.game.hud.toast('Une odeur de chaussettes vous saute au visage. Vous refermez vite.') },
        { x: 7.5, find: (s) => { s.game.player.armor = Math.min(100, (s.game.player.armor || 0) + 25); s.game.hud.toast('Un plastron de boxe ! Vous l’enfilez sous le pull (+25 armure).'); } },
      ];
      LOCKERS.forEach((L) => {
        const st = { done: false };
        B.act({ x: L.x, z: 14.6, r: 0.7, cond: () => !st.done, label: 'Fouiller un casier', act: (s) => {
          s.doMeter('Crocheter le cadenas', 1.0, [0.55, 0.7], (res) => {
            if (res !== 'parfait') { s.game.audio.fail(); s.game.hud.toast('Le cadenas résiste.'); return; }
            st.done = true;
            s.game.audio.click();
            if (s.watched()) { s.game.hud.toast('« Hé ! C’est mon casier ! » Un membre court prévenir l’accueil.'); s.alarm(1, 'vol'); }
            L.find(s);
          }, { heading: 0 });
        } });
      });
      // Showers.
      B.plane(8.97, 1.5, 13.6, 2.6, 3.0, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: repeatTex(tileTexture('#e0f2f1', '#b2dfdb', 8), 2, 2), roughness: 0.2 }));
      for (const z of [12.9, 14.3]) {
        B.box(8.6, z - 0.03, 8.97, z + 0.03, 2.25, 2.28, steel, null, false);
        B.cyl(8.55, z, 0.08, 2.15, 2.22, steel, null, 14);
      }
      B.act({ x: 8.0, z: 13.6, r: 0.9, label: 'Prendre une douche', act: (s) => s.doAction('Douche bien chaude…', 5, () => { s.flags.washed = true; s.heal(10, 'Propre et détendu (+10 santé).'); s.game.cam.drunk = 0; }, { heading: Math.PI / 2, sound: () => s.game.audio.noiseBurst(5, 3500, 0.12, 0.4) }) });
      // Speakers.
      for (const [x, z, ry] of [[-8.85, 2.5, Math.PI / 2], [8.85, 11.5, -Math.PI / 2]]) {
        const sp = B.box(x - 0.15, z - 0.2, x + 0.15, z + 0.2, 3.1, 3.6, black, null, false);
        sp.rotation.y = ry;
      }
      // People.
      B.npc('cashier', 6, 3.2, Math.PI, { till: t1, name: 'Jess, à l’accueil', outfit: { female: true, top: 0x111111, bottom: 0x111111, jacket: null, bag: null, legs: 'pants', hat: null, hairStyle: 'ponytail', sleeves: 'short' } });
      B.npc('manager', 0.5, 7.5, Math.PI / 2, { name: 'Kévin, le coach', anim: 'talk', outfit: { top: 0xd32f2f, bottom: 0x1a1a1a, jacket: null, bag: null, legs: 'shorts', hat: null, hairStyle: 'buzz', sleeves: 'short', build: 1.08 } });
      B.npc('regular', 6.8, 7.6, Math.PI / 2, { anim: 'lift', name: 'Un costaud', outfit: { top: 0x212121, sleeves: 'short', legs: 'shorts', jacket: null, bag: null, build: 1.1 } });
      B.npc('regular', -4.8, 9.2, -Math.PI / 2, { anim: 'box', name: 'Une boxeuse', outfit: { female: true, top: 0x1565c0, sleeves: 'short', legs: 'shorts', jacket: null, bag: null, hairStyle: 'ponytail' } });
      B.npc('regular', 3.8, 9.6, Math.PI, { anim: 'bench', y: 0.42, name: 'Un habitué', outfit: { top: 0x424242, sleeves: 'short', legs: 'shorts', jacket: null, bag: null } });
      B.npc('regular', -5.8, 5.15, Math.PI, { anim: 'sit', y: 0.36, name: 'Une cycliste', outfit: { female: true, top: 0xe0559a, sleeves: 'short', legs: 'shorts', jacket: null, bag: null } });
      B.npc('customer', 1.5, 4.0, 0, { outfit: { sleeves: 'short', legs: 'shorts', jacket: null, bag: null } });
      for (const [x, z] of [[1.5, 4.0], [-1.0, 9.5], [5.0, 5.2], [-5.5, 12.6], [2.5, 13.0], [0, 3.2]]) B.spot(x, z);
      B.light(-4, 4.5, 0xeef4ff, 46); B.light(4, 8.5, 0xeef4ff, 46); B.light(-3, 12.5, 0xeef4ff, 40);
    },
  };
}

export const QUARTIER = [boulangerie(), pharmacie(), bartabac(), salleDeSport()];

export const QUARTIER_NAMES = {
  boulange: ['Boulangerie Saint-Nizier', 'Au Pain Doré', 'La Fournée des Canuts', 'Maison Pralinette', 'Le Fournil de Bellecour', 'Boulangerie du Griffon', 'Aux Délices de la Martinière', 'Le Pétrin Lyonnais'],
  pharmacie: ['Pharmacie des Jacobins', 'Pharmacie Bellecour', 'Grande Pharmacie de la République', 'Pharmacie du Rhône', 'Pharmacie des Célestins'],
  tabac: ['Le Balto', 'Le Longchamp', 'Le Narval', 'Le Week-End', 'Le Zinc des Cordeliers', 'Le Vincennes', 'Le Rallye'],
  fitness: ['Gym des Gones', 'Fourvière Fitness', 'Praline Power Club', 'Le Ring des Canuts'],
};

export { inst, hplane, glowMat, repeatTex, glass, menu, consume, onMachine, pastryGeos, pastryTray };
