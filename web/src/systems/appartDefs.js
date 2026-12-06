// More flats behind the city's carriage doors, each with its own life: a
// silk weaver's loft in the old canut style, a grand Haussmann apartment
// where Madame takes tea by the fire, and a student's attic studio. Like
// the first flats, each interior is shared by several street doors.
// Layout in local metres: x across, z from the door inwards.

import * as THREE from 'three';
import { woodTexture } from '../world/brands.js';
import { rand } from '../util.js';
import { canvasTex, windowView, painting, makeCat } from './homeDefs.js';
import { chair, shelf, propGroup, hangGarment, revealPralines } from './interiorDefs.js';
import { inst, hplane, glowMat, repeatTex, glass, pastryGeos } from './quartierDefs.js';

// ---- Shared pieces ------------------------------------------------------------
// The flat's own front door instead of a shop window: wall, frame, open leaf.
function flatFront(B, wallMat, leafColor = 0x5d4037) {
  const { W, H } = B;
  // Hide the shop window of the shell (plinth, mullions, glass).
  for (const m of B.group.children) if (m.isMesh && m.position.z < -0.1 && m.position.z > -0.4) m.visible = false;
  B.box(-W / 2 - 0.3, -0.07, -0.62, 0, 0, H, wallMat, null, false);
  B.box(0.62, -0.07, W / 2 + 0.3, 0, 0, H, wallMat, null, false);
  B.box(-0.62, -0.07, 0.62, 0, 2.25, H, wallMat, null, false);
  // The stairwell landing seen through the open door (painted, always lit).
  const landing = canvasTex(256, 320, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#b9a684'); gr.addColorStop(0.75, '#d6c6a4'); gr.addColorStop(0.78, '#5b4632'); gr.addColorStop(1, '#4a3828');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    const lamp = c.createRadialGradient(200, 70, 4, 200, 70, 90);
    lamp.addColorStop(0, 'rgba(255,236,180,0.95)'); lamp.addColorStop(1, 'rgba(255,236,180,0)');
    c.fillStyle = lamp; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f5e7c0'; c.beginPath(); c.arc(200, 70, 9, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#3b2a1c'; c.lineWidth = 7; c.beginPath(); c.moveTo(-10, 250); c.lineTo(170, 120); c.stroke();
    c.lineWidth = 3;
    for (let x = 10; x < 170; x += 16) { const y = 250 - (x + 10) * 0.72; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 80); c.stroke(); }
    c.fillStyle = '#7a6248'; for (let k = 0; k < 6; k++) c.fillRect(0, 300 - k * 14 - 30, 150 - k * 22, 4);
    c.fillStyle = '#2b2b2b'; c.fillRect(214, 150, 20, 26);
    c.fillStyle = '#c9a227'; c.fillRect(219, 156, 10, 3);
  });
  B.plane(0, 1.3, -1.2, 2.4, 2.8, 0, new THREE.MeshBasicMaterial({ map: landing, fog: false }));
  for (const sx of [-1, 1]) B.plane(sx * 1.2, 1.3, -0.6, 1.2, 2.8, -sx * Math.PI / 2, new THREE.MeshBasicMaterial({ color: 0x9c8b6e, fog: false }));
  const lf = B.plane(0, 0.004, -0.6, 2.4, 1.2, 0, new THREE.MeshBasicMaterial({ color: 0x5b4632, fog: false }));
  lf.rotation.x = -Math.PI / 2;
  const frame = B.mat(0xf2eee6, { roughness: 0.5 });
  B.box(-0.7, -0.02, -0.6, 0.05, 0, 2.3, frame, null, false);
  B.box(0.6, -0.02, 0.7, 0.05, 0, 2.3, frame, null, false);
  B.box(-0.7, -0.02, 0.7, 0.05, 2.25, 2.35, frame, null, false);
  const hinge = new THREE.Group();
  hinge.position.set(0.62, 0, 0.04);
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.22, 0.05), B.mat(leafColor, { roughness: 0.45 }));
  leaf.position.set(-0.59, 1.11, 0);
  leaf.castShadow = true;
  hinge.add(leaf);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), B.mat(0xc9a227, { metalness: 0.9, roughness: 0.25 }));
  knob.position.set(-1.07, 1.0, 0.05);
  hinge.add(knob);
  hinge.rotation.y = Math.PI - 0.12;
  B.group.add(hinge);
}

// Sleep somewhere (y: height of the mattress), wake up at (wx, wz).
function sleepAt(s, x, z, y, heading, wx, wz) {
  const g = s.game, pl = g.player;
  if (g.police.wanted > 0) { g.hud.toast('Impossible de dormir avec la police aux trousses.'); return; }
  const B = s.current.B;
  pl.x = B.ox + x; pl.z = B.oz + z;
  s.doAction('Zzz…', 2.5, () => {
    g.hud.fade(1.4, () => {
      g.sky.time = 8;
      pl.x = B.ox + wx; pl.z = B.oz + wz;
      pl.health = 100; pl.stamina = 1;
      g.persist();
      g.hud.toast('Bien dormi ! Il est 8 h. Partie sauvegardée.');
    });
  }, { anim: 'dead', y, heading });
}

// A cat wandering inside a box of the room.
function cat(B, color, x0, x1, z0, z1) {
  const c = makeCat(B, color);
  c.x = c.tx = (x0 + x1) / 2; c.z = c.tz = (z0 + z1) / 2;
  c.box = [x0, x1, z0, z1];
  c.act = B.act({ x: c.x, z: c.z, r: 0.9, label: 'Caresser le chat', act: (s) => { s.game.audio.tone(140, 0.6, 0.05, 'sawtooth'); s.heal(3, 'Ronron… (+3 santé)'); c.t = 4; } });
  B.cat = c;
  return c;
}

function walkCat(s, dt) {
  const B = s.current.B, c = B.cat;
  if (!c) return;
  c.t -= dt;
  const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz);
  if (d > 0.1 && c.t <= 0) {
    const nx = c.x + (dx / d) * 0.6 * dt, nz = c.z + (dz / d) * 0.6 * dt;
    if (B.grid.blocked(B.ox + nx, B.oz + nz)) { c.t = 1; c.tx = c.x; c.tz = c.z; }
    else { c.x = nx; c.z = nz; c.heading = Math.atan2(dx, dz); c.walk += dt * 9; }
  } else if (c.t <= 0) {
    c.t = rand.range(3, 9);
    for (let k = 0; k < 10; k++) {
      const tx = rand.range(c.box[0], c.box[1]), tz = rand.range(c.box[2], c.box[3]);
      if (!B.grid.blocked(B.ox + tx, B.oz + tz)) { c.tx = tx; c.tz = tz; break; }
    }
  }
  c.obj.position.set(c.x, 0, c.z);
  c.obj.rotation.y = c.heading;
  const moving = d > 0.1 && c.t <= 0;
  c.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(c.walk + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.5 : 0; });
  c.tail.rotation.z = Math.sin(s.game.time * 2) * 0.3;
  c.act.x = c.x; c.act.z = c.z;
}

// Notes played on the game's synth: [midi, beats], at bpm.
function playNotes(g, notes, bpm = 90, type = 'triangle', vol = 0.06) {
  const beat = 60 / bpm;
  let t = 0;
  for (const [m, b, chord] of notes) {
    if (m) for (const n of [m, ...(chord || [])]) g.audio.tone(440 * 2 ** ((n - 69) / 12), b * beat * 1.1, vol, type, t);
    t += b * beat;
  }
  return t;
}

// Put the player on a seat for a mini-game; returns a function to stand up.
function onSeat(s, lx, lz, heading) {
  const pl = s.game.player, B = s.current.B, back = { x: pl.x, z: pl.z };
  pl.x = B.ox + lx; pl.z = B.oz + lz; pl.heading = heading;
  return () => { pl.x = back.x; pl.z = back.z; };
}

// ---- Canut loft -------------------------------------------------------------------
function tometteTexture() {
  const t = canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = '#7a3a22'; c.fillRect(0, 0, w, h);
    const r = 32, dx = r * Math.sqrt(3);
    for (let row = -1; row < h / (r * 1.5) + 1; row++) {
      for (let col = -1; col < w / dx + 1; col++) {
        const cx = col * dx + (row % 2 ? dx / 2 : 0), cy = row * r * 1.5;
        c.fillStyle = rand.pick(['#b5552f', '#a94b29', '#c0603a', '#9c4426', '#b85a34']);
        c.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; c.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2)); }
        c.closePath(); c.fill();
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function stoneTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#b9ab92'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 70; k++) {
      c.fillStyle = rand.pick(['#cbbd9f', '#a89a80', '#d6cab0', '#9d8f76']);
      const x = rand() * w, y = rand() * h, rw = 20 + rand() * 40, rh = 12 + rand() * 22;
      c.beginPath(); c.ellipse(x, y, rw / 2, rh / 2, rand() * 0.3, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(60,50,40,0.35)'; c.lineWidth = 2; c.stroke();
    }
  });
}

function silkTexture() {
  const t = canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#8e1b2c'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d9a441'; c.lineWidth = 2;
    for (let y = 16; y < h; y += 32) for (let x = 16; x < w; x += 32) {
      c.beginPath(); c.moveTo(x, y - 12); c.quadraticCurveTo(x + 12, y, x, y + 12); c.quadraticCurveTo(x - 12, y, x, y - 12); c.stroke();
      c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function drawArt(c, w, h, seed) {
  const pal = [['#f4f1de', '#e07a5f', '#3d405b', '#81b29a', '#f2cc8f'], ['#fefae0', '#e0559a', '#283618', '#dda15e', '#bc6c25'], ['#edf2f4', '#2b2d42', '#ef233c', '#8d99ae', '#ffb703']][seed % 3];
  c.fillStyle = pal[0]; c.fillRect(0, 0, w, h);
  for (let k = 0; k < 18; k++) {
    c.globalAlpha = 0.5 + rand() * 0.5;
    c.fillStyle = rand.pick(pal.slice(1));
    const x = rand() * w, y = rand() * h;
    if (rand() < 0.4) { c.beginPath(); c.arc(x, y, 8 + rand() * 50, 0, Math.PI * 2); c.fill(); }
    else if (rand() < 0.6) { c.save(); c.translate(x, y); c.rotate(rand() * 3); c.fillRect(-30, -6, 60 + rand() * 80, 10 + rand() * 30); c.restore(); }
    else { c.strokeStyle = c.fillStyle; c.lineWidth = 3 + rand() * 8; c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(rand() * w, rand() * h, rand() * w, rand() * h, rand() * w, rand() * h); c.stroke(); }
  }
  c.globalAlpha = 1;
}

const ALBUMS = [
  { label: 'Jazz manouche au Hot Club de Lyon', notes: [[62, 0.5], [65, 0.5], [69, 0.5], [72, 1], [70, 0.5], [69, 0.5], [67, 1], [65, 0.5], [64, 0.5], [62, 2]], bpm: 150 },
  { label: 'Chansons de canuts (1834)', notes: [[60, 1], [62, 1], [64, 1], [65, 2], [64, 1], [62, 1], [60, 3]], bpm: 100 },
  { label: 'Électro de la Fête des Lumières', notes: [[57, 0.5], [57, 0.5], [64, 0.5], [57, 0.5], [67, 0.5], [57, 0.5], [64, 0.5], [62, 0.5], [57, 0.5], [57, 0.5], [64, 0.5], [69, 1]], bpm: 128 },
  { label: 'Valse lente des quais de Saône', notes: [[67, 1], [71, 1], [74, 1], [72, 2], [71, 1], [69, 2], [67, 1], [66, 3]], bpm: 110 },
];

function loftCanut() {
  return {
    id: 'loft', brand: 'immeuble', size: [16, 14], height: 4.6, home: true, noKit: true, generic: 'immeuble',
    welcome: 'Au dernier étage, un ancien atelier de canut : 4,60 m sous plafond, poutres, tomettes et un vrai métier Jacquard.',
    update(s, dt) {
      const B = s.current.B;
      walkCat(s, dt);
      if (B.vinyl) B.vinyl.rotation.y += dt * (B.playT > 0 ? 3.5 : 0);
      B.playT = Math.max(0, (B.playT || 0) - dt);
      if (!s.meter) B.weaving = false;
      if (B.batten) B.batten.rotation.x = B.weaving || B.weaveT > 0 ? Math.sin(s.time * 9) * 0.12 : 0;
      B.weaveT = Math.max(0, (B.weaveT || 0) - dt);
    },
    build(B, sys) {
      const H = B.H;
      B.shell({ floor: tometteTexture(), floorTile: 2.5, floorRough: 0.7, wall: 0xf2ece1, frame: 0x3e2a1e, signInside: false, panels: false, ceiling: 0xe9e1d2 });
      const wallM = B.mat(0xf2ece1, { roughness: 0.9 });
      flatFront(B, wallM, 0x4e6b5c);
      const oak = B.mat(0x6b4a2e, { roughness: 0.75 }), dark = B.mat(0x1e1e1e, { roughness: 0.4 });
      const white = B.mat(0xffffff, { roughness: 0.2 }), brass = B.mat(0xc9a227, { metalness: 0.85, roughness: 0.3 });
      // Beams "à la française", a stone wall, tall windows.
      for (let z = 0.8; z < 14; z += 1.6) B.box(-8, z - 0.11, 8, z + 0.11, H - 0.32, H, oak, null, false);
      B.box(-0.2, 0, 0.2, 14, H - 0.58, H - 0.32, oak, null, false);
      B.plane(7.97, H / 2, 6.5, 6, H, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: repeatTex(stoneTexture(), 3, 2.3), roughness: 0.95 }));
      for (const z of [3.0, 6.8, 11.0]) windowView(B, sys, -7.98, 2.4, z, 1.6, 3.0, Math.PI / 2);
      // Edison bulbs hanging from the beams.
      const bulb = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffb74d, emissiveIntensity: 1.4 });
      for (const [x, z] of [[-4, 3.2], [-2, 6.4], [-4, 9.6], [1.5, 4.8], [4, 8.0], [-1, 11.2]]) {
        B.cyl(x, z, 0.006, 2.9, H - 0.32, dark, null, 4);
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), bulb);
        b.position.set(x, 2.84, z); b.scale.y = 1.3;
        B.group.add(b);
      }
      // ---- The Jacquard loom ----
      const loomWood = B.mat(0x5a3a1e, { roughness: 0.7 });
      for (const [x, z] of [[3.1, 2.0], [6.7, 2.0], [3.1, 4.1], [6.7, 4.1]]) B.box(x - 0.06, z - 0.06, x + 0.06, z + 0.06, 0, 3.4, loomWood);
      for (const z of [2.0, 4.1]) B.box(3.05, z - 0.05, 6.75, z + 0.05, 3.25, 3.4, loomWood);
      for (const x of [3.1, 6.7]) B.box(x - 0.05, 2.0, x + 0.05, 4.1, 0.55, 0.65, loomWood);
      const warpBeam = B.cyl(4.9, 2.15, 0.13, 0.85, 0.95, B.mat(0xf3ead7, { roughness: 0.9 }), null, 16);
      warpBeam.rotation.z = Math.PI / 2; warpBeam.scale.set(1, 3.5 / 0.1, 1); warpBeam.position.y = 0.9;
      const silk = silkTexture();
      const clothBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.4, 20), new THREE.MeshStandardMaterial({ map: repeatTex(silk, 1, 3), roughness: 0.35, metalness: 0.15 }));
      clothBeam.rotation.z = Math.PI / 2; clothBeam.position.set(4.9, 0.85, 4.15);
      B.group.add(clothBeam);
      const woven = hplane(B, 4.9, 1.0, 3.92, 3.0, 0.3, new THREE.MeshStandardMaterial({ map: repeatTex(silk, 3, 0.5), roughness: 0.35, metalness: 0.15, side: THREE.DoubleSide }));
      woven.rotation.x = -Math.PI / 2 + 0.05;
      const G = pastryGeos();
      const threads = [], cords = [];
      for (let k = 0; k < 72; k++) {
        const x = 3.45 + k * 0.0405;
        threads.push({ x, y: 0.98, z: 2.95, rx: 0.03, sx: 0.004, sy: 0.004, sz: 1.6, c: k % 9 === 0 ? 0xd9a441 : 0xf6efe0 });
        if (k % 2 === 0) cords.push({ x, y: 2.25, z: 3.0, sx: 0.003, sy: 2.2, sz: 0.003, c: 0xe8e0d0 });
      }
      inst(B, G.box, threads, { rough: 0.6, cast: false });
      inst(B, G.box, cords, { rough: 0.6, cast: false });
      // The warp sheet and the harness cords, as fine thread textures.
      const strings = canvasTex(256, 64, (c, w) => {
        c.clearRect(0, 0, w, 64);
        for (let x = 1; x < w; x += 3) { c.fillStyle = Math.round(x) % 31 < 4 ? '#e0b04a' : '#fffaf0'; c.fillRect(x, 0, 2, 64); }
      });
      const warpMat = new THREE.MeshStandardMaterial({ map: repeatTex(strings, 3, 4), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6 });
      hplane(B, 4.9, 0.975, 2.95, 2.9, 1.6, warpMat).rotation.x = -Math.PI / 2 + 0.06;
      B.plane(4.9, 2.25, 3.0, 2.4, 2.2, 0, new THREE.MeshStandardMaterial({ map: repeatTex(strings, 2, 6), transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6 }));
      // The jacquard head and its chain of punched cards.
      B.box(3.7, 2.3, 6.1, 3.8, 3.4, 4.15, B.mat(0x4a2f18, { roughness: 0.6 }));
      const cards = [];
      for (let k = 0; k < 30; k++) cards.push({ x: 3.58, y: 2.15 + k * 0.065, z: 3.05, rx: k % 2 ? 0.55 : -0.55, sx: 0.006, sy: 0.07, sz: 0.36, c: 0xd9c7a0 });
      inst(B, G.box, cards, { rough: 0.9 });
      // The batten swings while weaving.
      const batten = new THREE.Group();
      batten.position.set(4.9, 3.2, 3.55);
      for (const x of [-1.6, 1.6]) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.15, 0.05), loomWood); a.position.set(x, -1.07, 0); batten.add(a); }
      const reed = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.12, 0.05), loomWood);
      reed.position.y = -2.12; batten.add(reed);
      B.group.add(batten);
      B.batten = batten;
      B.box(3.9, 4.6, 5.9, 5.0, 0.52, 0.58, loomWood, null);
      for (const x of [4.0, 5.8]) B.box(x - 0.04, 4.62, x + 0.04, 4.98, 0, 0.52, loomWood, null, false);
      B.solid(3, 1.8, 7, 4.0);
      B.act({ x: 4.9, z: 5.1, r: 1.1, label: 'Tisser de la soie au métier Jacquard', act: (s) => {
        const g = s.game;
        if (s.flags.weaveAt !== undefined && g.time - s.flags.weaveAt < 90) { g.hud.toast('Le coupon n’est pas fini de sécher. Revenez plus tard.'); return; }
        let good = 0, n = 0;
        const back = { x: g.player.x, z: g.player.z };
        g.player.x = B.ox + 4.9; g.player.z = B.oz + 4.85;
        B.weaving = true;
        const pass = () => s.doMeter(`Lancer la navette : passe ${n + 1}/3`, 0.95 + n * 0.12, [0.56, 0.7], (res) => {
          n++;
          if (res === 'parfait') good++;
          B.weaveT = 1.2;
          g.audio.noiseBurst(0.08, 900, 0.3); g.audio.noiseBurst(0.06, 600, 0.2);
          if (n < 3) { pass(); return; }
          g.player.x = back.x; g.player.z = back.z;
          B.weaving = false;
          s.flags.weaveAt = g.time;
          if (!good) { g.hud.toast('Les fils se croisent n’importe comment. Le coupon est raté.'); return; }
          const pay = 8 + good * 7;
          g.addMoney(pay); g.audio.cash();
          g.hud.toast(`Un coupon de soie damassée, rouge et or. Un antiquaire de la Croix-Rousse vous le prend ${pay} €.`);
        }, { anim: 'sit', y: 0.1, heading: Math.PI });
        pass();
      } });
      // ---- Painter's corner by the window ----
      for (const [dx, rz] of [[-0.25, 0.12], [0.25, -0.12]]) { const l = B.box(-5.55, 4.2 + dx - 0.02, -5.5, 4.2 + dx + 0.02, 0, 1.9, oak, null, false); l.rotation.x = rz; }
      B.box(-5.75, 4.18, -5.7, 4.22, 0, 1.8, oak, null, false).rotation.z = -0.25;
      B.box(-5.6, 3.8, -5.45, 4.6, 0.7, 0.74, oak, null, false);
      const art = document.createElement('canvas');
      art.width = 256; art.height = 320;
      drawArt(art.getContext('2d'), 256, 320, 0);
      const artTex = new THREE.CanvasTexture(art);
      artTex.colorSpace = THREE.SRGBColorSpace;
      B.plane(-5.44, 1.25, 4.2, 0.8, 1.0, Math.PI / 2, new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.7 }));
      B.box(-6.4, 5.0, -5.7, 5.6, 0.7, 0.74, oak, 'obst');
      for (const [x, z] of [[-6.35, 5.05], [-5.75, 5.05], [-6.35, 5.55], [-5.75, 5.55]]) B.box(x - 0.02, z - 0.02, x + 0.02, z + 0.02, 0, 0.7, oak, null, false);
      const pots = [];
      for (let k = 0; k < 7; k++) pots.push({ x: -6.3 + (k % 4) * 0.17, y: 0.79, z: 5.15 + Math.floor(k / 4) * 0.25, sx: 0.045, sy: 0.09, sz: 0.045, c: [0xe63946, 0xf4a261, 0x2a9d8f, 0xe0559a, 0x264653, 0xe9c46a, 0xffffff][k] });
      inst(B, G.cyl, pots, { rough: 0.3 });
      B.solid(-6, 3.8, -5.4, 4.6);
      B.act({ x: -4.6, z: 4.2, r: 1.0, label: 'Peindre une toile', act: (s) => s.doAction('Coups de pinceau inspirés…', 5, () => {
        drawArt(art.getContext('2d'), 256, 320, rand.int(0, 9));
        artTex.needsUpdate = true;
        const titles = ['Praline au crépuscule', 'Fourvière sous la pluie', 'Les quais, la nuit', 'Le gone pensif', 'Soie et béton'];
        const e = rand.int(8, 28);
        s.game.addMoney(e); s.game.audio.cash();
        s.game.hud.toast(`Vous signez « ${rand.pick(titles)} ». Une galerie de la Croix-Rousse l’achète ${e} € sur photo.`);
      }, { heading: -Math.PI / 2 }) });
      // ---- Living corner: chesterfield, pallet table, kilim, record player ----
      const kilim = canvasTex(256, 192, (c, w, h) => {
        c.fillStyle = '#a63d2f'; c.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 24) { c.fillStyle = y % 48 ? '#e9c46a' : '#264653'; for (let x = 0; x < w; x += 32) { c.beginPath(); c.moveTo(x, y + 12); c.lineTo(x + 16, y); c.lineTo(x + 32, y + 12); c.lineTo(x + 16, y + 24); c.fill(); } }
      });
      const rug = hplane(B, -3.3, 0.008, 8.4, 4.4, 3.0, new THREE.MeshStandardMaterial({ map: kilim, roughness: 1 }));
      rug.receiveShadow = true;
      const leather = B.mat(0x6d3b1f, { roughness: 0.45 });
      B.box(-5.2, 10.0, -1.4, 10.95, 0, 0.42, leather, 'obst');
      B.box(-5.2, 10.6, -1.4, 10.95, 0.42, 0.95, leather);
      for (const x of [-5.2, -1.6]) B.box(x, 10.0, x + 0.2, 10.95, 0.42, 0.68, leather);
      for (let k = 0; k < 3; k++) B.box(-4.95 + k * 1.15, 10.05, -3.85 + k * 1.15, 10.6, 0.42, 0.54, leather);
      for (const x of [-4.3, -3.3, -2.3]) B.act({ x, z: 9.5, r: 0.55, label: 'S’affaler dans le chesterfield', act: (s) => s.sitAt(x, 10.3, Math.PI) });
      B.box(-4.3, 8.0, -2.3, 8.8, 0, 0.32, B.mat(0xc8a46b, { roughness: 0.9 }), 'obst');
      for (let k = 0; k < 6; k++) B.box(-4.3 + k * 0.36, 8.0, -4.05 + k * 0.36, 8.8, 0.32, 0.35, B.mat(0xb8935a, { roughness: 0.9 }), null, false);
      B.prop(propGroup(B, -3.6, 0.35, 8.3, 0.3, 0.06, (add) => {
        add(new THREE.CylinderGeometry(0.06, 0.05, 0.12, 14), B.mat(0xffffff, { roughness: 0.3 }), 0, 0.06, 0);
      }), { half: [0.06, 0.06, 0.06], mass: 0.2, name: 'un mug', fragile: true, color: 0xffffff });
      B.prop(propGroup(B, -2.8, 0.35, 8.5, -0.2, 0.012, (add) => add(new THREE.BoxGeometry(0.25, 0.024, 0.32), B.mat(0x2a9d8f, { roughness: 0.6 }), 0, 0.012, 0)), { half: [0.125, 0.012, 0.16], mass: 0.4, name: 'un livre d’art',
        use: { label: 'Feuilleter le livre d’art', act: (s) => s.game.hud.toast(rand.pick(['« Les soyeux lyonnais, 1800-1900 » : des pages de damas somptueux.', '« La révolte des canuts » : « Vivre en travaillant ou mourir en combattant ».', '« Street art à la Croix-Rousse » : vous reconnaissez votre rue.'])) } });
      chair(B, -1.0, 8.4, 0x2f3e46, 0);
      // Record player on wine crates.
      B.box(-7.7, 8.0, -6.9, 9.2, 0, 0.62, B.mat(0x9c7a4c, { roughness: 0.9 }), 'obst');
      B.box(-7.65, 8.25, -6.95, 8.95, 0.62, 0.7, B.mat(0x3e2723, { roughness: 0.4 }));
      const platter = B.cyl(-7.3, 8.55, 0.15, 0.7, 0.72, B.mat(0xb0b6ba, { metalness: 0.9, roughness: 0.3 }), null, 24);
      void platter;
      const vinyl = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.006, 32), B.mat(0x111111, { roughness: 0.25 }));
      vinyl.position.set(-7.3, 0.725, 8.55);
      const label = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.008, 16), B.mat(0xe63946));
      label.position.x = 0.02; vinyl.add(label);
      B.group.add(vinyl);
      B.vinyl = vinyl;
      B.box(-7.1, 8.8, -7.07, 8.82, 0.72, 0.76, B.mat(0xb0b6ba, { metalness: 0.9 }), null, false);
      const sleeves = [];
      for (let k = 0; k < 14; k++) sleeves.push({ x: -7.65 + k * 0.05, y: 0.3, z: 9.6, rz: (k % 3) * 0.04, sx: 0.012, sy: 0.31, sz: 0.31, c: rand.pick([0xe63946, 0x264653, 0xf4a261, 0xffffff, 0x111111, 0x2a9d8f]) });
      B.box(-7.7, 9.35, -6.9, 9.85, 0, 0.3, B.mat(0x9c7a4c, { roughness: 0.9 }), 'obst');
      inst(B, G.box, sleeves, { rough: 0.5 });
      B.act({ x: -6.4, z: 8.6, r: 0.9, label: 'Mettre un vinyle', act: (s) => {
        const g = s.game;
        g.hud.shop('Platine vinyle', 'Les disques du locataire précédent.', ALBUMS.map((a) => ({ label: a.label, price: 0, action: () => {
          g.hud.closeShop();
          B.playT = playNotes(g, a.notes, a.bpm, 'triangle', 0.05) + 0.5;
          g.hud.toast(`« ${a.label} » : le craquement du vinyle, puis la musique.`);
          return true;
        } })));
      } });
      // ---- Mezzanine with the bed, kitchen underneath ----
      B.box(2, 10, 8, 14, 2.4, 2.55, oak, null, true);
      for (const x of [2.15, 5.5]) B.cyl(x, 10.1, 0.08, 0, 2.4, oak, 'obst', 10);
      for (let x = 2.1; x <= 8; x += 0.5) B.box(x - 0.02, 9.98, x + 0.02, 10.02, 2.55, 3.45, dark, null, false);
      for (let z = 10; z <= 14; z += 0.5) if (z < 11 || z > 12) B.box(2.0, z - 0.02, 2.04, z + 0.02, 2.55, 3.45, dark, null, false);
      B.box(2, 9.97, 8, 10.03, 3.42, 3.48, dark, null, false);
      B.box(1.97, 10, 2.07, 11, 3.42, 3.48, dark, null, false);
      B.box(1.97, 12, 2.07, 14, 3.42, 3.48, dark, null, false);
      B.box(3.6, 11.6, 7.4, 13.8, 2.55, 2.75, white, null, false);
      B.box(3.62, 11.6, 6.4, 13.78, 2.75, 2.85, B.mat(0x7d93ad, { roughness: 0.95 }), null, false);
      B.box(6.5, 11.9, 7.3, 13.5, 2.75, 2.9, white, null, false);
      for (const z of [11.15, 11.75]) B.box(1.62, z - 0.03, 1.68, z + 0.03, 0, 2.6, oak, null, false).rotation.z = -0.16;
      for (let y = 0.3; y < 2.6; y += 0.32) B.box(1.63 + (y - 1.3) * 0.16, 11.12, 1.69 + (y - 1.3) * 0.16, 11.78, y, y + 0.04, oak, null, false);
      B.act({ x: 1.1, z: 11.45, r: 0.9, label: 'Grimper sur la mezzanine et dormir (sauvegarde)', act: (s) => s.doAction('Vous grimpez à l’échelle…', 1.4, () => sleepAt(s, 5.2, 12.7, 2.78, Math.PI / 2, 1.0, 11.45), { anim: 'pullup', heading: Math.PI / 2 }) });
      // Kitchen counter, island, copper pans, vintage fridge.
      const cab = B.mat(0x4e6b5c, { roughness: 0.5 }), top = B.mat(0x3b3b3b, { roughness: 0.3 });
      B.box(2.4, 13.3, 7.9, 14, 0, 0.88, cab, 'obst');
      B.box(2.4, 13.25, 7.9, 14, 0.88, 0.92, top);
      B.box(3.0, 13.45, 3.6, 13.85, 0.86, 0.93, B.mat(0xb0b6ba, { metalness: 0.85, roughness: 0.3 }));
      B.box(5.0, 13.4, 5.8, 13.9, 0.92, 0.94, dark);
      for (let x = 2.6; x < 7.8; x += 1.3) B.box(x, 13.75, x + 1.1, 14, 1.4, 1.43, oak, null, false);
      const jars = [];
      for (let k = 0; k < 16; k++) jars.push({ x: 2.7 + k * 0.32, y: 1.52, z: 13.88, sx: 0.05, sy: 0.16, sz: 0.05, c: rand.pick([0xf4a261, 0xe9c46a, 0xffffff, 0x8d6e63, 0xd62828]) });
      inst(B, G.cyl, jars, { rough: 0.2, metal: 0.05 });
      B.box(3.3, 12.18, 6.6, 12.22, 2.0, 2.04, brass, null, false);
      for (let k = 0; k < 5; k++) {
        const px = 3.6 + k * 0.7, r = 0.1 + (k % 3) * 0.03;
        B.cyl(px, 12.2, 0.006, 1.7, 2.0, dark, null, 4);
        B.cyl(px, 12.2, r, 1.55 - r * 0.3, 1.7, B.mat(0xb87333, { metalness: 0.9, roughness: 0.3 }), null, 18);
      }
      B.box(3.4, 11.2, 5.9, 11.95, 0, 0.9, oak, 'obst');
      B.box(3.35, 11.15, 5.95, 12.0, 0.9, 0.95, B.mat(0xe8e2d6, { roughness: 0.25 }));
      for (const x of [3.9, 4.9]) chair(B, x, 10.7, 0x3e3e3e, 0);
      B.box(7.15, 10.9, 7.95, 11.75, 0, 1.6, B.mat(0xa8d5ba, { roughness: 0.3, metalness: 0.1 }), 'obst');
      B.box(7.12, 11.1, 7.15, 11.15, 0.9, 1.3, B.mat(0xdddddd, { metalness: 0.9 }), null, false);
      B.act({ x: 6.6, z: 11.3, r: 0.8, label: 'Se servir dans le frigo', act: (s) => s.doAction('Vous fouillez le frigo…', 2, () => s.heal(15, rand.pick(['Un reste de saucisson brioché (+15 santé).', 'De la cervelle de canut et du pain (+15 santé).', 'Un yaourt et une pomme (+15 santé).'])), { heading: Math.PI / 2 }) });
      B.act({ x: 5.4, z: 12.6, r: 0.8, label: 'Cuisiner des quenelles', act: (s) => {
        s.game.audio.sizzle(2);
        s.doMeter('Les quenelles gonflent au four… sortez-les à temps !', 0.3, [0.6, 0.76], (res) => {
          if (res === 'parfait') s.heal(40, 'Quenelles soufflées, sauce Nantua : parfait (+40 santé).');
          else if (res === 'tôt') s.heal(15, 'Un peu crues au milieu (+15 santé).');
          else { s.heal(5, 'Brûlées. Le détecteur de fumée s’affole (+5 santé).'); s.game.audio.alarm(); }
        }, { heading: 0 });
      } });
      B.act({ x: 3.3, z: 12.6, r: 0.7, label: 'Se faire un café', act: (s) => s.doAction('La cafetière italienne glougloute…', 2.4, () => { s.game.player.stamina = 1; s.game.hud.toast('Un café corsé. Endurance au maximum.'); }, { heading: 0, sound: () => s.game.audio.noiseBurst(2.2, 1200, 0.1) }) });
      // Claw-foot bathtub behind a folding screen.
      const enamel = B.mat(0xfbfbf8, { roughness: 0.15, side: THREE.DoubleSide });
      const tubWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.9, 0.5, 40, 1, true), enamel);
      tubWall.scale.set(0.42, 1, 0.82); tubWall.position.set(-7.3, 0.43, 13.0); tubWall.castShadow = true;
      const tubFloor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), enamel);
      tubFloor.rotation.x = -Math.PI / 2; tubFloor.scale.set(0.42, 0.82, 1); tubFloor.position.set(-7.3, 0.19, 13.0);
      const tubRim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 8, 40), enamel);
      tubRim.rotation.x = Math.PI / 2; tubRim.scale.set(0.42, 0.82, 0.5); tubRim.position.set(-7.3, 0.68, 13.0);
      const water = new THREE.Mesh(new THREE.CircleGeometry(0.97, 40), new THREE.MeshStandardMaterial({ color: 0x9fd3e6, roughness: 0.05, transparent: true, opacity: 0.75 }));
      water.rotation.x = -Math.PI / 2; water.scale.set(0.42, 0.82, 1); water.position.set(-7.3, 0.55, 13.0);
      B.group.add(tubWall, tubFloor, tubRim, water);
      const foam = [];
      for (let k = 0; k < 14; k++) foam.push({ x: -7.3 + rand.range(-0.25, 0.25), y: 0.56, z: 13.0 + rand.range(-0.5, 0.6), sx: 0.06 + rand() * 0.05, sy: 0.025, sz: 0.06 + rand() * 0.05, c: 0xffffff });
      inst(B, G.ball, foam, { rough: 0.9, cast: false });
      for (const [x, z] of [[-7.6, 12.45], [-7.0, 12.45], [-7.6, 13.55], [-7.0, 13.55]]) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), brass); f.position.set(x, 0.09, z); f.scale.y = 1.4; B.group.add(f); }
      B.cyl(-7.3, 12.12, 0.02, 0.5, 0.95, brass, null, 8);
      B.box(-7.33, 12.12, -7.27, 12.32, 0.92, 0.95, brass, null, false);
      B.solid(-7.75, 12.2, -6.85, 13.85);
      const toile = canvasTex(128, 256, (c, w, h) => {
        c.fillStyle = '#efe4cc'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#8c3b2e'; c.lineWidth = 2;
        for (let y = 20; y < h; y += 60) for (let x = 20; x < w; x += 60) {
          c.beginPath(); c.arc(x, y, 12, 0, Math.PI * 1.6); c.stroke();
          c.beginPath(); c.moveTo(x - 18, y + 22); c.quadraticCurveTo(x, y + 6, x + 22, y + 26); c.stroke();
          c.beginPath(); c.ellipse(x + 8, y - 16, 6, 3, 0.6, 0, Math.PI * 2); c.stroke();
        }
        c.fillStyle = '#5d3a1f'; c.fillRect(0, 0, w, 6); c.fillRect(0, h - 6, w, 6); c.fillRect(0, 0, 5, h); c.fillRect(w - 5, 0, 5, h);
      });
      const toileM = new THREE.MeshStandardMaterial({ map: toile, roughness: 0.9 });
      for (let k = 0; k < 3; k++) { const p = B.box(-5.95, 11.3 + k * 0.85, -5.92, 12.1 + k * 0.85, 0.05, 1.75, toileM, null); p.rotation.y = k % 2 ? 0.25 : -0.25; }
      B.act({ x: -5.4, z: 13.0, r: 0.9, label: 'Prendre un bain', act: (s) => {
        const pl = s.game.player, back = { x: pl.x, z: pl.z };
        pl.x = s.current.B.ox - 7.3; pl.z = s.current.B.oz + 13.15;
        s.doAction('Un bain bien chaud…', 6, () => { pl.x = back.x; pl.z = back.z; s.flags.washed = true; s.game.cam.drunk = 0; s.heal(25, 'Détendu comme jamais (+25 santé).'); }, { anim: 'sit', y: -0.12, heading: Math.PI, sound: () => s.game.audio.noiseBurst(4, 1800, 0.1) });
      } });
      // Books on crates, a bike on the wall, plants.
      shelf(B, -5.6, 13.4, -2.0, 14, 2.0, [0x8d1c1c, 0x1b5e20, 0x0d47a1, 0xf9a825, 0x4e342e, 0xeceff1, 0x6a1b9a], 41, 0x9c7a4c);
      const bike = new THREE.Group();
      for (const z of [-0.5, 0.5]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.02, 6, 24), dark); w.rotation.y = Math.PI / 2; w.position.z = z; bike.add(w); }
      for (const [y, z, l, r] of [[0.2, 0, 0.75, 0.3], [0.05, -0.25, 0.55, -0.9], [0.05, 0.25, 0.6, 0.9]]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, l), B.mat(0x2a9d8f, { metalness: 0.4 })); t.position.set(0, y, z); t.rotation.x = r; bike.add(t); }
      bike.position.set(7.8, 2.3, 5.2);
      B.group.add(bike);
      cat(B, 0x9e9e9e, -6, 1.5, 5, 9.5);
      B.light(-3.5, 6, 0xffe2b8, 28); B.light(4.5, 6.5, 0xffe8c8, 26); B.light(4.5, 12.4, 0xffd9a8, 20);
    },
  };
}

// ---- Haussmann apartment ----------------------------------------------------------
function herringbone() {
  // "Point de Hongrie": columns of slanted planks meeting in chevrons.
  const t = canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = '#3e2614'; c.fillRect(0, 0, w, h);
    const cw = 64, ph = 32;
    for (let k = 0; k < w / cw; k++) {
      const x0 = k * cw, x1 = x0 + cw, up = k % 2 === 0;
      for (let r = -3; r < h / ph + 3; r++) {
        const y = r * ph, yl = up ? y : y + cw, yr = up ? y + cw : y;
        const tone = rand.pick(['#8a5a2e', '#7a4f28', '#94643a', '#6f4622', '#86562c']);
        const gr = c.createLinearGradient(x0, 0, x1, 0);
        gr.addColorStop(0, tone); gr.addColorStop(0.5, '#9a6a3c'); gr.addColorStop(1, tone);
        c.fillStyle = gr;
        c.beginPath(); c.moveTo(x0, yl + 1); c.lineTo(x1, yr + 1); c.lineTo(x1, yr + ph - 1); c.lineTo(x0, yl + ph - 1); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(40,20,8,0.25)'; c.lineWidth = 1;
        for (let g = 0; g < 3; g++) { const o = 6 + g * 8 + rand() * 4; c.beginPath(); c.moveTo(x0 + 2, yl + o); c.lineTo(x1 - 2, yr + o); c.stroke(); }
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function flameTex() {
  return canvasTex(64, 128, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,60,0,0)'); gr.addColorStop(0.35, 'rgba(255,110,20,0.75)'); gr.addColorStop(0.8, 'rgba(255,210,110,1)'); gr.addColorStop(1, 'rgba(255,250,210,1)');
    c.fillStyle = gr; c.shadowColor = 'rgba(255,140,40,0.9)'; c.shadowBlur = 10;
    c.beginPath(); c.moveTo(w / 2, 4); c.bezierCurveTo(w * 0.8, h * 0.38, w * 0.95, h * 0.75, w / 2, h - 4); c.bezierCurveTo(w * 0.05, h * 0.75, w * 0.2, h * 0.38, w / 2, 4); c.fill();
  });
}

function persianRug() {
  return canvasTex(512, 384, (c, w, h) => {
    c.fillStyle = '#7b1f2b'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d9b26f'; c.lineWidth = 10; c.strokeRect(18, 18, w - 36, h - 36);
    c.strokeStyle = '#1d3557'; c.lineWidth = 16; c.strokeRect(44, 44, w - 88, h - 88);
    c.fillStyle = '#e9d8a6';
    for (let k = 0; k < 40; k++) { const a = (k / 40) * Math.PI * 2; c.beginPath(); c.arc(w / 2 + Math.cos(a) * 110, h / 2 + Math.sin(a) * 70, 6, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#1d3557'; c.beginPath(); c.ellipse(w / 2, h / 2, 80, 50, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#d9b26f'; c.beginPath(); c.ellipse(w / 2, h / 2, 40, 24, 0, 0, Math.PI * 2); c.fill();
  });
}

// Satie, Gymnopédie n° 1 (opening), in G / D major-7 swaying chords.
const GYMNOPEDIE = [
  [43, 1, [59, 62, 66]], [0, 2], [38, 1, [57, 61, 66]], [0, 2],
  [43, 1, [59, 62, 66, 78]], [0, 1], [81, 1], [38, 1, [57, 61, 66, 79]], [78, 1], [73, 1],
  [43, 1, [59, 62, 66, 71]], [73, 1], [74, 1], [38, 1, [57, 61, 66, 69]], [0, 2],
  [43, 1, [59, 62, 66, 66]], [0, 2], [38, 1, [57, 61, 66]], [0, 2],
];

function chandelier(B, x, z, y) {
  const gold = B.mat(0xc9a227, { metalness: 0.9, roughness: 0.25 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xffd28a, emissiveIntensity: 1.6 });
  B.cyl(x, z, 0.35, B.H - 0.03, B.H, B.mat(0xf6f1e7, { roughness: 0.6 }), null, 24);
  B.cyl(x, z, 0.015, y + 0.3, B.H, gold, null, 6);
  const c = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), gold);
  c.position.set(x, y + 0.2, z); B.group.add(c);
  const drops = [], arms = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2, r = 0.42;
    arms.push({ x: x + Math.cos(a) * r * 0.5, y: y + 0.15, z: z + Math.sin(a) * r * 0.5, ry: -a, sx: r, sy: 0.015, sz: 0.015, c: 0xc9a227 });
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), glow);
    b.position.set(x + Math.cos(a) * r, y + 0.22, z + Math.sin(a) * r); B.group.add(b);
    for (let j = 0; j < 3; j++) drops.push({ x: x + Math.cos(a + 0.3) * (r - 0.1), y: y + 0.08 - j * 0.07, z: z + Math.sin(a + 0.3) * (r - 0.1), sx: 0.018, sy: 0.03, sz: 0.018, c: 0xeef6ff });
  }
  inst(B, pastryGeos().box, arms, { metal: 0.9, rough: 0.25, cast: false });
  inst(B, new THREE.OctahedronGeometry(1, 0), drops, { mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0.2, transparent: true, opacity: 0.75 }), cast: false });
}

// Picture-frame mouldings on a wall: axis 'x' (wall along x at z = at) or 'z'.
function mouldings(B, axis, at, a0, a1, mat, inward) {
  const span = a1 - a0, n = Math.max(1, Math.round(span / 1.7)), w = span / n;
  for (let k = 0; k < n; k++) {
    const s = a0 + k * w + 0.18, e = a0 + (k + 1) * w - 0.18;
    for (const [y0, y1] of [[0.35, 0.95], [1.25, B.H - 0.55]]) {
      const seg = (p0, p1, q0, q1) => (axis === 'x' ? B.box(p0, at, p1, at + inward * 0.03, q0, q1, mat, null, false) : B.box(at, p0, at + inward * 0.03, p1, q0, q1, mat, null, false));
      seg(s, e, y0, y0 + 0.035); seg(s, e, y1 - 0.035, y1);
      seg(s, s + 0.035, y0, y1); seg(e - 0.035, e, y0, y1);
    }
  }
}

function haussmann() {
  return {
    id: 'haussmann', brand: 'immeuble', size: [16, 16], height: 3.9, home: true, noKit: true, generic: 'immeuble',
    welcome: 'Le concierge vous laisse monter au 2e : parquet point de Hongrie, moulures, lustres… et Madame qui prend le thé.',
    update(s, dt) {
      const B = s.current.B;
      if (B.flames) B.flames.forEach((f, i) => { f.scale.y = (0.85 + i * 0.1) * (0.8 + Math.sin(s.time * (9 + i * 2.3) + i) * 0.2 + rand() * 0.1); f.rotation.y += dt * (0.4 + i * 0.15); });
      const L = s.lightPool[2];
      if (L && B.lights[2]) L.intensity = B.lights[2].intensity * 0.3 * (B.lightsOff ? 0.4 : 0.85 + Math.sin(s.time * 13) * 0.08 + rand() * 0.07);
      if (B.pendulum) B.pendulum.rotation.z = Math.sin(s.time * Math.PI) * 0.12;
    },
    build(B, sys) {
      const H = B.H;
      B.shell({ floor: herringbone(), floorTile: 2.5, floorRough: 0.3, wall: 0xf4efe4, frame: 0x3e2a1e, signInside: false, panels: false, ceiling: 0xfaf7f0 });
      const wallM = B.mat(0xf4efe4, { roughness: 0.85 });
      flatFront(B, wallM, 0xf2eee6);
      const moul = B.mat(0xfbf8f1, { roughness: 0.6 }), gold = B.mat(0xc9a227, { metalness: 0.9, roughness: 0.25 });
      const marble = B.mat(0xeeeae2, { roughness: 0.15 }), dark = B.mat(0x1a1a1a, { roughness: 0.4 });
      // Cornice, wall panels, the enfilade between salon and dining room.
      for (const [x0, z0, x1, z1] of [[-8, 0, -7.85, 16], [7.85, 0, 8, 16], [-8, 15.85, 8, 16]]) B.box(x0, z0, x1, z1, H - 0.22, H, moul, null, false);
      B.wallX(8, -8, 8, wallM, [[-2, 2]]);
      for (const x of [-2.1, 1.95]) B.box(x, 8.3, x + 0.15, 8.7, 0, 2.6, moul, null, false);
      B.box(-2.1, 8.3, 2.1, 8.7, 2.5, 2.65, moul, null, false);
      mouldings(B, 'x', 8.39, -7.8, -2.3, moul, -1);
      mouldings(B, 'x', 8.39, 2.3, 7.8, moul, -1);
      mouldings(B, 'z', 7.99, 0.6, 4.8, moul, -1);
      // ---- Salon: the fireplace ----
      B.box(-8, 3.0, -7.55, 3.25, 0, 1.15, marble);
      B.box(-8, 4.75, -7.55, 5.0, 0, 1.15, marble);
      B.box(-8, 2.9, -7.42, 5.1, 1.15, 1.25, marble);
      B.box(-8, 3.25, -7.6, 4.75, 0.85, 1.15, marble);
      B.box(-8, 3.25, -7.92, 4.75, 0, 0.85, dark, null, false);
      B.box(-7.92, 3.25, -7.55, 4.75, 0, 0.04, dark, null, false);
      B.box(-7.95, 2.85, -7.1, 5.15, 0, 0.03, marble, null, false);
      for (const [dx, rz] of [[-0.08, 0.25], [0.08, -0.2], [0, 0]]) { const l = B.cyl(-7.72 + dx, 4.0, 0.055, 0, 0.6, B.mat(0x4e342e, { roughness: 1 }), null, 8); l.rotation.set(Math.PI / 2, 0, rz); l.position.y = dx === 0 ? 0.17 : 0.1; }
      const flameMat = new THREE.MeshBasicMaterial({ map: flameTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const flameGeo = new THREE.PlaneGeometry(0.32, 0.55);
      flameGeo.translate(0, 0.27, 0);
      B.flames = [];
      for (const [dz, k] of [[-0.24, 0.8], [0, 1.1], [0.24, 0.9]]) {
        const f = new THREE.Group();
        for (const r of [0, Math.PI / 2]) { const m = new THREE.Mesh(flameGeo, flameMat); m.rotation.y = r; f.add(m); }
        f.position.set(-7.72, 0.14, 4.0 + dz);
        f.scale.setScalar(k);
        B.group.add(f);
        B.flames.push(f);
      }
      const embers = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.7), new THREE.MeshBasicMaterial({ color: 0xff5a10, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      embers.rotation.x = -Math.PI / 2; embers.position.set(-7.72, 0.05, 4.0);
      B.group.add(embers);
      B.solid(-8, 2.9, -7.1, 5.1);
      const mirror = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.6), new THREE.MeshStandardMaterial({ color: 0x8f9aa0, metalness: 1, roughness: 0.08 }));
      mirror.position.set(-7.97, 2.15, 4.0); mirror.rotation.y = Math.PI / 2;
      B.group.add(mirror);
      for (const [z0, z1, y0, y1] of [[3.1, 4.9, 2.95, 3.03], [3.1, 4.9, 1.32, 1.38], [3.1, 3.16, 1.32, 3.03], [4.84, 4.9, 1.32, 3.03]]) B.box(-7.98, z0, -7.92, z1, y0, y1, gold, null, false);
      for (const z of [3.3, 4.7]) { B.cyl(-7.7, z, 0.03, 1.25, 1.5, gold, null, 8); const fl = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffd28a })); fl.position.set(-7.7, 1.56, z); B.group.add(fl); }
      B.box(-7.8, 3.85, -7.6, 4.15, 1.25, 1.5, gold, null, false);
      B.act({ x: -6.6, z: 4.0, r: 1.0, label: 'Tisonner le feu', act: (s) => {
        const g = s.game;
        for (let k = 0; k < 3; k++) g.effects.sparks(new THREE.Vector3(s.current.B.ox - 7.7, 0.5, s.current.B.oz + 4.0), 0xffa040, 8);
        g.audio.noiseBurst(0.5, 1800, 0.12);
        s.doAction('Vous ravivez les braises…', 1.5, () => s.heal(5, 'La chaleur du feu vous réchauffe (+5 santé).'), { anim: 'crouch', heading: -Math.PI / 2 });
      } });
      // Rug, sofa, armchairs, tea table.
      hplane(B, -4.4, 0.008, 4.0, 4.6, 3.6, new THREE.MeshStandardMaterial({ map: persianRug(), roughness: 1 }));
      const velvet = B.mat(0xe6d5b8, { roughness: 0.85 }), wood = B.mat(0x5d3a1f, { roughness: 0.45 });
      B.box(-2.4, 2.9, -1.6, 5.1, 0, 0.45, velvet, 'obst');
      B.box(-1.85, 2.9, -1.6, 5.1, 0.45, 1.0, velvet);
      B.box(-1.62, 2.9, -1.58, 5.1, 0.95, 1.02, gold, null, false);
      for (const z of [2.9, 4.9]) B.box(-2.4, z, -1.6, z + 0.2, 0.45, 0.7, velvet);
      for (const z of [3.4, 4.0, 4.6]) B.act({ x: -3.5, z, r: 0.6, label: 'S’asseoir dans le canapé', act: (s) => s.sitAt(-2.05, z, -Math.PI / 2) });
      const armchair = (x, z, rot, solid = true) => {
        const g = new THREE.Group();
        const add = (w, h, d, px, py, pz, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(px, py, pz); b.castShadow = true; g.add(b); };
        add(0.7, 0.1, 0.65, 0, 0.42, 0, velvet); add(0.7, 0.55, 0.1, 0, 0.72, -0.3, velvet);
        for (const sx of [-0.33, 0.33]) add(0.06, 0.25, 0.6, sx, 0.6, 0, wood);
        for (const [lx, lz] of [[-0.3, -0.27], [0.3, -0.27], [-0.3, 0.27], [0.3, 0.27]]) add(0.05, 0.4, 0.05, lx, 0.2, lz, wood);
        g.position.set(x, 0, z); g.rotation.y = rot;
        B.group.add(g);
        if (solid) B.solid(x - 0.35, z - 0.35, x + 0.35, z + 0.35);
      };
      armchair(-5.6, 2.0, 0.46);
      armchair(-5.6, 6.0, 2.68, false);
      B.box(-5.0, 3.4, -4.2, 4.6, 0.42, 0.46, wood, 'obst');
      for (const [x, z] of [[-4.95, 3.45], [-4.25, 3.45], [-4.95, 4.55], [-4.25, 4.55]]) B.box(x - 0.025, z - 0.025, x + 0.025, z + 0.025, 0, 0.42, wood, null, false);
      const porcelain = B.mat(0xfafafa, { roughness: 0.15 });
      B.prop(propGroup(B, -4.6, 0.46, 3.8, 0.4, 0.09, (add) => {
        add(new THREE.SphereGeometry(0.09, 16, 12), porcelain, 0, 0.09, 0).scale.y = 0.85;
        add(new THREE.CylinderGeometry(0.015, 0.02, 0.12, 8), porcelain, 0.1, 0.1, 0).rotation.z = -0.8;
        add(new THREE.TorusGeometry(0.045, 0.01, 6, 12), porcelain, -0.1, 0.1, 0).rotation.y = Math.PI / 2;
        add(new THREE.SphereGeometry(0.02, 8, 6), gold, 0, 0.18, 0);
      }), { half: [0.13, 0.09, 0.09], mass: 1, name: 'la théière en porcelaine', fragile: true, color: 0xfafafa,
        use: { label: 'Se servir une tasse de thé', act: (s) => s.doAction('Un Darjeeling, petit doigt levé…', 2, () => { s.game.player.stamina = 1; s.heal(8, 'Délicieux (+8 santé).'); }, { sound: () => s.game.audio.gulp() }) } });
      for (const [x, z] of [[-4.8, 4.3], [-4.4, 4.35]]) B.prop(propGroup(B, x, 0.46, z, 0, 0.03, (add) => {
        add(new THREE.CylinderGeometry(0.06, 0.06, 0.008, 16), porcelain, 0, 0.004, 0);
        add(new THREE.CylinderGeometry(0.04, 0.03, 0.05, 14), porcelain, 0, 0.033, 0);
      }), { half: [0.06, 0.03, 0.06], mass: 0.15, name: 'une tasse de Limoges', fragile: true, color: 0xfafafa });
      const macarons = [];
      for (let k = 0; k < 7; k++) macarons.push({ x: -4.4 + Math.cos(k) * 0.07, y: 0.48, z: 3.6 + Math.sin(k) * 0.07, sx: 0.02, sy: 0.018, sz: 0.02, c: [0xf8bbd0, 0xc5e1a5, 0xfff59d, 0xb39ddb, 0xffcc80, 0xe0559a, 0x8d6e63][k] });
      inst(B, pastryGeos().cyl, macarons, { rough: 0.6 });
      // ---- The grand piano ----
      const lacquer = B.mat(0x0a0a0a, { roughness: 0.08, metalness: 0.3 });
      B.box(3.6, 1.75, 5.3, 3.15, 0.72, 1.02, lacquer);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.3, 24, 1, false, 0, Math.PI), lacquer);
      tail.position.set(5.3, 0.87, 2.45); tail.castShadow = true;
      B.group.add(tail);
      const harp = canvasTex(256, 128, (c, w, h) => {
        c.fillStyle = '#a8842c'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#3a2a14'; for (let k = 0; k < 6; k++) c.fillRect(30 + k * 38, 0, 6, h);
        for (let y = 4; y < h; y += 3) { c.fillStyle = y < h * 0.3 ? '#b87333' : '#e0e0e0'; c.fillRect(0, y, w, 1); }
      });
      const harpMat = new THREE.MeshStandardMaterial({ map: harp, metalness: 0.6, roughness: 0.35 });
      hplane(B, 4.45, 1.023, 2.45, 1.65, 1.35, harpMat);
      const harpTail = new THREE.Mesh(new THREE.CircleGeometry(0.69, 24, -Math.PI / 2, Math.PI), harpMat);
      harpTail.rotation.x = -Math.PI / 2; harpTail.position.set(5.3, 1.023, 2.45);
      B.group.add(harpTail);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.025, 1.4), lacquer);
      lid.position.set(4.6, 1.5, 2.26); lid.rotation.x = -0.75; lid.castShadow = true;
      B.group.add(lid);
      B.box(3.72, 2.05, 3.75, 2.85, 1.02, 1.32, lacquer, null, false).rotation.z = -0.25;
      for (const [x, z] of [[3.75, 1.9], [3.75, 3.0], [5.8, 2.45]]) B.cyl(x, z, 0.06, 0, 0.72, lacquer, null, 10);
      B.box(3.3, 1.8, 3.62, 3.1, 0.68, 0.76, lacquer);
      const whites = [], blacks = [];
      for (let k = 0; k < 36; k++) {
        whites.push({ x: 3.46, y: 0.775, z: 1.83 + k * 0.035, sx: 0.28, sy: 0.02, sz: 0.032, c: 0xfffdf5 });
        if ([0, 1, 3, 4, 5].includes(k % 7) && k < 35) blacks.push({ x: 3.52, y: 0.795, z: 1.83 + k * 0.035 + 0.0175, sx: 0.17, sy: 0.022, sz: 0.018, c: 0x111111 });
      }
      inst(B, pastryGeos().box, whites, { rough: 0.25, cast: false });
      inst(B, pastryGeos().box, blacks, { rough: 0.2, cast: false });
      B.box(2.7, 2.1, 3.1, 2.8, 0.45, 0.52, lacquer);
      B.solid(3.3, 1.6, 6.1, 3.3);
      B.act({ x: 2.4, z: 2.45, r: 0.9, label: 'Jouer du piano', act: (s) => {
        const g = s.game, B2 = s.current.B;
        const pl = g.player, back = { x: pl.x, z: pl.z };
        pl.x = B2.ox + 2.9; pl.z = B2.oz + 2.45;
        const dur = playNotes(g, GYMNOPEDIE, 72, 'sine', 0.07);
        s.doAction('Vous jouez Satie, « Gymnopédie n° 1 »…', Math.min(12, dur), () => {
          pl.x = back.x; pl.z = back.z;
          if (!s.flags.pianoTip) { s.flags.pianoTip = true; g.addMoney(20); g.audio.cash(); g.hud.toast('Madame : « Quel toucher ! Tenez, pour vos leçons. » +20 €'); }
          else g.hud.toast('Madame applaudit poliment du bout des gants.');
        }, { anim: 'sit', heading: Math.PI / 2 });
      } });
      // Tall windows with velvet curtains.
      const curtain = B.mat(0x7b1f2b, { roughness: 0.9, side: THREE.DoubleSide });
      for (const z of [6.0, 12.0]) {
        windowView(B, sys, 7.98, 2.0, z, 1.4, 2.8, -Math.PI / 2);
        for (const dz of [-1.0, 1.0]) B.box(7.8, z + dz - 0.22, 7.95, z + dz + 0.22, 0.02, 3.55, curtain, null, false);
        B.box(7.7, z - 1.3, 7.98, z + 1.3, 3.5, 3.7, gold, null, false);
      }
      // Paintings, one of them hides the safe.
      painting(B, 7.98, 2.1, 3.0, 1.2, 0.9, -Math.PI / 2, 4);
      painting(B, 0, 2.2, 15.94, 1.4, 1.0, Math.PI, 5);
      mouldings(B, 'x', 15.99, -6.8, 6.8, moul, -1);
      const safeMesh = B.box(-8, 5.9, -7.9, 6.5, 1.4, 2.0, B.mat(0x37474f, { metalness: 0.8, roughness: 0.3 }), null, false);
      safeMesh.visible = false;
      const pic = new THREE.Group();
      const pc = canvasTex(256, 200, (c, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#8fb3c9'); gr.addColorStop(1, '#d9c7a0'); c.fillStyle = gr; c.fillRect(0, 0, w, h); c.fillStyle = '#5d7a4a'; c.beginPath(); c.moveTo(0, h * 0.7); c.quadraticCurveTo(w * 0.4, h * 0.45, w, h * 0.65); c.lineTo(w, h); c.lineTo(0, h); c.fill(); c.fillStyle = '#f2efe6'; c.fillRect(w * 0.6, h * 0.35, 30, 40); });
      const frameM = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.8), gold);
      const canvasM = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.68), new THREE.MeshStandardMaterial({ map: pc, roughness: 0.6 }));
      canvasM.position.z = 0.005;
      pic.add(frameM, canvasM);
      pic.position.set(-7.97, 1.7, 6.2); pic.rotation.y = Math.PI / 2;
      B.group.add(pic);
      const safe = { lifted: false, robbed: false };
      B.act({ x: -7.1, z: 6.2, r: 0.8, cond: () => !safe.lifted, label: 'Regarder le paysage de près', act: (s) => {
        safe.lifted = true; pic.position.y = 2.45; pic.rotation.z = 0.15; safeMesh.visible = true;
        s.game.audio.click();
        s.game.hud.toast('Le tableau bascule sur son clou… un coffre-fort est encastré derrière !');
      } });
      B.act({ x: -7.1, z: 6.2, r: 0.8, cond: () => safe.lifted && !safe.robbed, label: 'Percer le coffre-fort', act: (s) => {
        const g = s.game;
        let ok = 0;
        const turn = (i) => s.doMeter(`Combinaison : chiffre ${i + 1}/3`, 0.85 + i * 0.2, [0.6, 0.7], (res) => {
          if (res === 'parfait') ok++;
          g.audio.click();
          if (i < 2) { turn(i + 1); return; }
          if (ok < 2) { g.audio.fail(); g.hud.toast(`${ok}/3 chiffres : le coffre résiste.`); return; }
          safe.robbed = true;
          const amount = rand.int(220, 480);
          for (let k = 0; k < 4; k++) g.pickups.spawn('cash', s.current.B.ox - 6.9 + rand.range(-0.3, 0.3), s.current.B.oz + 6.2 + rand.range(-0.4, 0.4), { amount: Math.round(amount / 4), ttl: 60 });
          g.audio.cash();
          if (s.watched()) { g.hud.toast('Madame : « Au voleur ! Gaston, appelez la police ! »'); s.alarm(2, 'cambriolage'); g.police.setWanted(Math.max(g.police.wanted, 2), s.current.door.x, s.current.door.z); }
          else g.hud.toast(`Bijoux et liasses : ${amount} € ! Personne n’a rien remarqué… pour l’instant.`);
        }, { heading: -Math.PI / 2 });
        turn(0);
      } });
      // Grandfather clock.
      B.box(-7.95, 7.25, -7.45, 7.8, 0, 2.2, wood, 'obst');
      const face = canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#f5ecd7'; c.beginPath(); c.arc(64, 64, 60, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#3e2723'; c.lineWidth = 4; c.stroke(); c.fillStyle = '#3e2723'; c.font = 'bold 14px Georgia'; c.textAlign = 'center'; for (let k = 1; k <= 12; k++) { const a = (k / 12) * Math.PI * 2; c.fillText(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][k - 1], 64 + Math.sin(a) * 44, 69 - Math.cos(a) * 44); } c.lineWidth = 4; c.beginPath(); c.moveTo(64, 64); c.lineTo(64, 30); c.moveTo(64, 64); c.lineTo(86, 72); c.stroke(); });
      const cf = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), new THREE.MeshStandardMaterial({ map: face, roughness: 0.5 }));
      cf.position.set(-7.44, 1.85, 7.52); cf.rotation.y = Math.PI / 2;
      B.group.add(cf);
      B.plane(-7.44, 0.95, 7.52, 0.32, 0.9, Math.PI / 2, glass(0.25));
      const pend = new THREE.Group();
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.55, 0.01), gold); rod.position.y = -0.28; pend.add(rod);
      const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.015, 18), gold); bob.rotation.z = Math.PI / 2; bob.position.y = -0.58; pend.add(bob);
      pend.position.set(-7.5, 1.4, 7.52); pend.rotation.y = Math.PI / 2;
      B.group.add(pend);
      B.pendulum = pend;
      B.act({ x: -6.7, z: 7.5, r: 0.8, label: 'Écouter l’horloge comtoise', act: (s) => {
        const t = s.game.sky.time, h = Math.floor(t) % 12 || 12;
        for (let k = 0; k < Math.min(h, 6); k++) s.game.audio.tone(392, 1.2, 0.06, 'sine', k * 0.9);
        s.game.hud.toast(`DONG… L’horloge sonne ${h} coup(s).`);
      } });
      // ---- Dining room ----
      chandelier(B, -3.6, 4.0, 2.9);
      chandelier(B, 0, 12.4, 2.9);
      B.box(-1.25, 10.3, 1.25, 14.6, 0.74, 0.78, wood, 'obst');
      B.box(-1.35, 10.2, 1.35, 14.7, 0.78, 0.785, B.mat(0xfbfbf8, { roughness: 0.8 }), null, false);
      for (const [x, z] of [[-1.1, 10.45], [1.1, 10.45], [-1.1, 14.45], [1.1, 14.45]]) B.box(x - 0.05, z - 0.05, x + 0.05, z + 0.05, 0, 0.74, wood, null, false);
      const plates = [], rims = [], cutlery = [];
      const seats = [[-1.6, 11.0, Math.PI / 2], [-1.6, 12.45, Math.PI / 2], [-1.6, 13.9, Math.PI / 2], [1.6, 11.0, -Math.PI / 2], [1.6, 12.45, -Math.PI / 2], [1.6, 13.9, -Math.PI / 2]];
      for (const [x, z, r] of seats) {
        const c = chair(B, x, z, 0xe6d5b8, -1);
        c.obj.rotation.y = r;
        const px = x * 0.6;
        plates.push({ x: px, y: 0.79, z, sx: 0.13, sy: 0.01, sz: 0.13, c: 0xffffff });
        rims.push({ x: px, y: 0.789, z, sx: 0.14, sy: 0.008, sz: 0.14, c: 0xc9a227 });
        for (const dz of [-0.19, 0.19]) cutlery.push({ x: px, y: 0.79, z: z + dz, sx: 0.18, sy: 0.004, sz: 0.014, c: 0xd8d8d8 });
      }
      inst(B, pastryGeos().cyl, rims, { rough: 0.2, metal: 0.8, cast: false });
      inst(B, pastryGeos().cyl, plates, { rough: 0.15, cast: false });
      inst(B, pastryGeos().box, cutlery, { rough: 0.2, metal: 0.9, cast: false });
      for (const z of [11.6, 13.3]) {
        B.cyl(0, z, 0.08, 0.785, 0.8, gold, null, 12);
        B.cyl(0, z, 0.015, 0.8, 1.15, gold, null, 8);
        for (const dx of [-0.15, 0, 0.15]) {
          B.cyl(dx, z, 0.012, 1.08, 1.3, B.mat(0xfaf3e3), null, 8);
          const fl = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffc46b }));
          fl.position.set(dx, 1.32, z); fl.scale.y = 1.6;
          B.group.add(fl);
        }
        B.box(-0.17, z - 0.01, 0.17, z + 0.01, 1.07, 1.09, gold, null, false);
      }
      // Sideboard with the family silver.
      B.box(-8, 9.8, -7.4, 13.6, 0, 0.95, wood, 'obst');
      B.box(-8, 9.75, -7.35, 13.65, 0.95, 0.99, marble);
      const china = [];
      for (let k = 0; k < 8; k++) china.push({ x: -7.9, y: 1.18, z: 10.1 + k * 0.42, rz: Math.PI / 2 - 0.15, sx: 0.12, sy: 0.012, sz: 0.12, c: 0xfafafa });
      inst(B, pastryGeos().cyl, china, { rough: 0.15 });
      B.prop(propGroup(B, -7.65, 0.99, 12.8, 0, 0.06, (add) => {
        add(new THREE.BoxGeometry(0.45, 0.1, 0.3), wood, 0, 0.05, 0);
        add(new THREE.BoxGeometry(0.44, 0.02, 0.29), B.mat(0x7b1f2b, { roughness: 1 }), 0, 0.1, 0);
        for (let k = 0; k < 6; k++) add(new THREE.BoxGeometry(0.2, 0.006, 0.015), B.mat(0xdcdcdc, { metalness: 0.95, roughness: 0.2 }), 0, 0.11, -0.1 + k * 0.04);
      }), { half: [0.23, 0.06, 0.15], mass: 3, name: 'l’argenterie de famille', color: 0xdcdcdc,
        use: { label: 'Glisser l’argenterie dans un sac', cond: (ps, p) => !p.data.taken, act: (s, p) => { p.data.taken = true; s.steal({ name: 'l’argenterie de famille', value: 140 }); } } });
      const vase = B.cyl(-7.7, 11.0, 0.09, 0.99, 1.35, B.mat(0x1d3557, { roughness: 0.15 }), null, 16);
      void vase;
      const flowers = [];
      for (let k = 0; k < 12; k++) flowers.push({ x: -7.7 + rand.range(-0.15, 0.15), y: 1.45 + rand() * 0.2, z: 11.0 + rand.range(-0.15, 0.15), sx: 0.05, sy: 0.05, sz: 0.05, c: rand.pick([0xffffff, 0xf8bbd0, 0xe0559a, 0xfff59d]) });
      inst(B, pastryGeos().ball, flowers, { rough: 0.8 });
      // Library wall.
      shelf(B, 7.2, 9.2, 8, 10.9, 3.4, [0x5d1010, 0x1b3d1b, 0x0d2a47, 0x6d4c41, 0x3e2723, 0x8d6e63, 0xb08d57], 51, 0x4e342e);
      shelf(B, 7.2, 13.1, 8, 15.6, 3.4, [0x5d1010, 0x1b3d1b, 0x0d2a47, 0x6d4c41, 0x3e2723, 0x8d6e63, 0xb08d57], 52, 0x4e342e);
      const ladder = new THREE.Group();
      for (const dz of [-0.25, 0.25]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.1, 0.05), wood); r.position.z = dz; ladder.add(r); }
      for (let y = -1.3; y < 1.5; y += 0.32) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 6), gold); r.rotation.x = Math.PI / 2; r.position.y = y; ladder.add(r); }
      ladder.position.set(6.95, 1.53, 14.3); ladder.rotation.z = -0.2;
      ladder.traverse((o) => { o.castShadow = true; });
      B.group.add(ladder);
      B.act({ x: 6.4, z: 14.2, r: 1.0, label: 'Choisir un livre ancien', act: (s) => {
        if (!s.flags.oldMap) { s.flags.oldMap = true; s.doAction('Vous feuilletez un vieux plan de Lyon…', 2.5, () => revealPralines(s, 2, 'Un plan de 1890 annoté à la main')); return; }
        s.game.hud.toast(rand.pick(['« Les Misérables », édition de 1862, dédicacé… à un certain Gaston.', '« Histoire des traboules », couvert de notes au crayon.', '« Le Petit Prince » d’un certain Lyonnais nommé Saint-Exupéry.']));
      } });
      // The residents.
      B.npc('manager', -5.6, 6.0, 2.68, { name: 'Madame de Bellecour', anim: 'sit', outfit: { female: true, top: 0x1d3557, bottom: 0x1d3557, legs: 'skirt', jacket: null, bag: null, hat: null, hairStyle: 'bun', hair: 0xd9d9d9 } });
      B.npc('cook', -6.7, 11.6, Math.PI / 2, { name: 'Gaston, le majordome', anim: 'idle', outfit: { top: 0xffffff, jacket: 0x111111, bottom: 0x111111, legs: 'pants', bag: null, hat: null, hairStyle: 'bald' } });
      B.act({ x: -4.9, z: 6.5, r: 0.9, label: 'Saluer Madame', act: (s) => s.game.hud.toast(rand.pick([
        'Madame : « Vous êtes le nouveau plombier ? Les toilettes sont au fond. »',
        'Madame : « Mon défunt mari était soyeux, vous savez. »',
        'Madame : « On a encore braqué la boutique Pralus. De mon temps, les voyous volaient des bijoux. »',
        'Madame : « Gaston, un thé pour notre invité. »',
      ])) });
      B.act({ x: -5.8, z: 11.6, r: 0.9, label: 'Demander un thé à Gaston', act: (s) => s.doAction('Gaston vous sert un thé fumant…', 2.5, () => s.heal(15, 'Gaston : « Avec un nuage de lait, Monsieur. » (+15 santé)'), { sound: () => s.game.audio.gulp() }) });
      for (const [x, z] of [[-3.0, 6.6], [0, 9.6], [4.5, 6.5], [-4.0, 14.8]]) B.spot(x, z);
      B.light(0.5, 4.5, 0xffe6c4, 30); B.light(0, 12.4, 0xffe6c4, 26); B.light(-7.0, 4.0, 0xff9a40, 18);
    },
  };
}

// ---- Student attic studio ------------------------------------------------------------
const GUITAR = [[52, 1, [59, 64, 67]], [0, 1], [48, 1, [55, 64, 67]], [0, 1], [50, 1, [57, 62, 66]], [0, 1], [47, 1, [54, 59, 62]], [0, 1], [52, 2, [59, 64, 67]]];
const COLOC = [
  'Léo : « T’as vu mes chaussettes ? Non ? Bon. »',
  'Léo : « Le proprio veut augmenter le loyer. Pour 18 m² sous les toits ! »',
  'Léo : « Partiels lundi. J’ai pas ouvert un livre. »',
  'Léo : « Une partie de karting ? Le perdant fait la vaisselle. »',
  'Léo : « Y a une praline rose qui traîne vers Ainay, je l’ai vue sur le groupe de la fac. »',
];

function studio() {
  return {
    id: 'studio', brand: 'immeuble', size: [10, 10], height: 3.2, home: true, generic: 'immeuble',
    welcome: 'Sept étages à pied jusqu’à une chambre de bonne : plafond mansardé, guirlande lumineuse et Léo, le coloc.',
    update(s, dt) {
      const B = s.current.B;
      if (B.fairy) B.fairy.material.emissiveIntensity = 1.0 + Math.sin(s.time * 2) * 0.4;
      void dt;
    },
    build(B) {
      const H = B.H;
      B.shell({ floor: woodTexture('#b08a5c'), floorTile: 1.6, floorRough: 0.6, wall: 0xf0ebe3, frame: 0x3e2a1e, signInside: false, panels: false, ceiling: 0xf6f3ee });
      const wallM = B.mat(0xf0ebe3, { roughness: 0.9 });
      flatFront(B, wallM, 0x8d6e63);
      const dark = B.mat(0x222222, { roughness: 0.4 }), wood = B.mat(0x9c7a4c, { roughness: 0.8 });
      // The sloping roof on the right, with a skylight.
      const slope = new THREE.BufferGeometry();
      slope.setAttribute('position', new THREE.Float32BufferAttribute([1, H, 0, 5, 1.3, 0, 5, 1.3, 10, 1, H, 0, 5, 1.3, 10, 1, H, 10], 3));
      slope.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      slope.computeVertexNormals();
      const sm = new THREE.Mesh(slope, B.mat(0xf3efe8, { roughness: 0.9, side: THREE.DoubleSide }));
      sm.receiveShadow = true;
      B.group.add(sm);
      const sky = canvasTex(64, 64, (c, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#9cc9ef'); gr.addColorStop(1, '#e3f1fb'); c.fillStyle = gr; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.ellipse(20, 30, 14, 6, 0, 0, Math.PI * 2); c.fill(); });
      const velux = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.3), new THREE.MeshBasicMaterial({ map: sky, fog: false }));
      velux.position.set(2.75, H - 0.83 - 0.02, 4.4);
      velux.rotation.set(0, 0, 0);
      velux.lookAt(2.75 - 0.43, H - 0.83 - 1, 4.4);
      velux.rotateZ(Math.PI / 2);
      B.group.add(velux);
      B.solid(4, 0, 5, 10);
      // Bed on pallets under the slope.
      B.box(2.2, 6.6, 3.95, 9.8, 0, 0.15, B.mat(0xc8a46b, { roughness: 0.95 }), 'obst');
      B.box(2.25, 6.65, 3.9, 9.75, 0.15, 0.33, B.mat(0xffffff, { roughness: 0.9 }));
      B.box(2.3, 6.7, 3.85, 8.8, 0.33, 0.43, B.mat(0x2a9d8f, { roughness: 0.95 }));
      for (const [x, z] of [[2.7, 7.6], [3.3, 8.2]]) { const b = new THREE.Mesh(pastryGeos().ball, B.mat(0x2a9d8f, { roughness: 0.95 })); b.scale.set(0.35, 0.1, 0.3); b.position.set(x, 0.43, z); B.group.add(b); }
      B.box(2.4, 9.15, 3.7, 9.65, 0.33, 0.5, B.mat(0xf5f5f5, { roughness: 0.9 }));
      B.act({ x: 1.5, z: 8.0, r: 0.9, label: 'Dormir (sauvegarde)', act: (s) => sleepAt(s, 3.0, 7.8, 0.42, Math.PI, 1.4, 8.0) });
      // Desk with the laptop.
      B.box(-5, 1.6, -4.25, 3.6, 0.72, 0.76, wood, 'obst');
      for (const [x, z] of [[-4.95, 1.65], [-4.3, 1.65], [-4.95, 3.55], [-4.3, 3.55]]) B.box(x - 0.02, z - 0.02, x + 0.02, z + 0.02, 0, 0.72, dark, null, false);
      const code = canvasTex(256, 160, (c, w, h) => {
        c.fillStyle = '#1e1e1e'; c.fillRect(0, 0, w, h);
        const cols = ['#c586c0', '#9cdcfe', '#dcdcaa', '#ce9178', '#6a9955'];
        for (let k = 0; k < 13; k++) { c.fillStyle = cols[k % 5]; c.fillRect(10 + (k % 4) * 10, 8 + k * 11, 40 + ((k * 37) % 150), 5); }
      });
      B.box(-4.75, 2.3, -4.45, 2.75, 0.76, 0.78, B.mat(0x9e9e9e, { metalness: 0.7 }), null, false);
      const scr = B.plane(-4.73, 0.92, 2.52, 0.42, 0.27, Math.PI / 2, glowMat(code, 0.9));
      scr.rotation.z = 0;
      B.box(-4.77, 2.3, -4.74, 2.75, 0.78, 1.06, B.mat(0x9e9e9e, { metalness: 0.7 }), null, false);
      B.cyl(-4.55, 3.3, 0.05, 0.76, 0.86, B.mat(0xe0559a, { roughness: 0.3 }), null, 12);
      const notes = [];
      for (let k = 0; k < 9; k++) notes.push({ x: -4.985, y: 1.2 + (k % 3) * 0.13, z: 1.9 + Math.floor(k / 3) * 0.14 + rand() * 0.03, ry: Math.PI / 2, sx: 0.09, sy: 0.09, sz: 0.003, c: rand.pick([0xfff176, 0xff8a80, 0x80d8ff]) });
      inst(B, pastryGeos().box, notes, { cast: false });
      const deskChair = chair(B, -3.75, 2.6, 0x212121, -1);
      deskChair.obj.rotation.y = -Math.PI / 2;
      B.act({ x: -3.2, z: 2.0, r: 0.8, label: 'Réviser ses partiels', act: (s) => {
        let ok = 0, n = 0;
        const back = onSeat(s, -3.75, 2.6, -Math.PI / 2);
        const q = () => s.doMeter(`Partiel de droit : question ${n + 1}/3`, 0.8 + n * 0.1, [0.55, 0.7], (res) => {
          n++;
          if (res === 'parfait') ok++;
          if (n < 3) { q(); return; }
          back();
          if (ok >= 2) { s.game.addMoney(15); s.game.audio.pass(); s.game.hud.toast(`${ok}/3 : mention bien ! La bourse tombe : +15 €.`); }
          else s.game.hud.toast(`${ok}/3. « Rattrapages en juin », dit le relevé de notes.`);
        }, { anim: 'sit', heading: -Math.PI / 2 });
        q();
      } });
      B.act({ x: -3.2, z: 3.2, r: 0.8, label: 'Coder sur le portable', act: (s) => s.doAction('Vous tapez du code…', 3, () => s.game.hud.toast('Vous codez un petit jeu de pralines qui tourne dans le navigateur. Ça vous rappelle quelque chose…'), { anim: 'work', heading: -Math.PI / 2 }) });
      // Kitchenette, mini-fridge, shower.
      B.box(-5, 5.0, -4.4, 7.3, 0, 0.88, B.mat(0xfafafa, { roughness: 0.4 }), 'obst');
      B.box(-5, 5.0, -4.35, 7.3, 0.88, 0.91, B.mat(0x795548, { roughness: 0.4 }));
      for (const z of [5.4, 5.8]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.008, 4, 18), B.mat(0x444444)); r.rotation.x = Math.PI / 2; r.position.set(-4.7, 0.92, z); B.group.add(r); }
      B.box(-4.95, 6.5, -4.45, 7.0, 0.86, 0.92, B.mat(0xb0b6ba, { metalness: 0.85, roughness: 0.3 }));
      B.cyl(-4.7, 6.15, 0.08, 0.91, 1.12, B.mat(0xd32f2f, { roughness: 0.3 }), null, 14);
      B.box(-5, 5.0, -4.7, 7.3, 1.5, 1.53, wood, null, false);
      const cups = [];
      for (let k = 0; k < 8; k++) cups.push({ x: -4.85, y: 1.6, z: 5.2 + k * 0.25, sx: 0.045, sy: 0.12, sz: 0.045, c: rand.pick([0xffc107, 0xd32f2f, 0xffffff]) });
      inst(B, pastryGeos().cyl, cups, { rough: 0.5 });
      B.act({ x: -3.9, z: 5.7, r: 0.8, label: 'Faire des pâtes', act: (s) => s.doAction('L’eau bout, les coquillettes cuisent…', 4, () => s.heal(20, 'Coquillettes au beurre et au gruyère, le festin étudiant (+20 santé).'), { heading: -Math.PI / 2, sound: () => s.game.audio.noiseBurst(3.5, 400, 0.06) }) });
      B.box(-5, 7.4, -4.4, 8.0, 0, 0.85, B.mat(0xeeeeee, { roughness: 0.3 }), 'obst');
      B.act({ x: -3.9, z: 7.7, r: 0.7, label: 'Prendre une bière dans le mini-frigo', act: (s) => s.doAction('Pschitt !', 1.6, () => { s.game.cam.drunk = Math.max(s.game.cam.drunk || 0, 10); s.game.hud.toast('Une blonde tiède : le frigo est en panne depuis septembre.'); }, { sound: () => s.game.audio.gulp() }) });
      B.box(-5, 8.6, -4.0, 10, 0, 0.08, B.mat(0xffffff, { roughness: 0.2 }), 'obst');
      B.plane(-4.0, 1.1, 9.3, 1.4, 2.0, Math.PI / 2, glass(0.2));
      B.plane(-4.5, 1.1, 8.6, 1.0, 2.0, 0, glass(0.2));
      B.cyl(-4.95, 9.5, 0.012, 0.08, 1.95, B.mat(0xb0b6ba, { metalness: 0.9 }), null, 6);
      B.cyl(-4.9, 9.5, 0.06, 1.9, 1.95, B.mat(0xb0b6ba, { metalness: 0.9 }), null, 12);
      B.act({ x: -3.4, z: 9.3, r: 0.8, label: 'Prendre une douche', act: (s) => s.doAction('Douche tiède (le ballon est petit)…', 4, () => { s.flags.washed = true; s.heal(10, 'Propre (+10 santé).'); }, { heading: -Math.PI / 2, sound: () => s.game.audio.noiseBurst(4, 3500, 0.1, 0.4) }) });
      // Beanbag, crate TV and console.
      const bean = new THREE.Mesh(pastryGeos().ball, B.mat(0xe76f51, { roughness: 0.9 }));
      bean.scale.set(0.55, 0.32, 0.5); bean.position.set(-1.0, 0.25, 6.7); bean.castShadow = true;
      B.group.add(bean);
      const bean2 = bean.clone();
      bean2.material = B.mat(0x2a9d8f, { roughness: 0.9 });
      bean2.position.set(0.3, 0.25, 6.5);
      B.group.add(bean2);
      B.box(-1.5, 4.3, -0.5, 4.75, 0, 0.45, wood, 'obst');
      B.box(-1.4, 4.45, -0.6, 4.5, 0.45, 0.95, dark);
      const game = canvasTex(160, 96, (c, w, h) => { c.fillStyle = '#4caf50'; c.fillRect(0, 0, w, h); c.fillStyle = '#795548'; c.fillRect(0, h * 0.55, w, h); c.fillStyle = '#e53935'; c.fillRect(70, 50, 20, 12); c.fillStyle = '#1e88e5'; c.fillRect(40, 62, 20, 12); });
      B.plane(-1.0, 0.7, 4.51, 0.76, 0.46, 0, glowMat(game, 0.9));
      B.npc('regular', -1.0, 6.75, Math.PI, { name: 'Léo, le coloc', anim: 'sit', y: -0.12, outfit: { top: 0x264653, sleeves: 'short', legs: 'shorts', jacket: null, bag: null, hat: null, hairStyle: 'curly' } });
      B.act({ x: -1.0, z: 7.7, r: 0.9, label: 'Parler à Léo, le coloc', act: (s) => {
        const line = rand.pick(COLOC);
        if (line.includes('praline') && !s.flags.leoHint) { s.flags.leoHint = true; s.game.hud.toast(line); setTimeout(() => { if (s.current) revealPralines(s, 1, 'Le groupe de la fac'); }, 2000); return; }
        s.game.hud.toast(line);
      } });
      B.act({ x: 0.9, z: 5.7, r: 0.8, label: 'Faire une partie de karting avec Léo', act: (s) => {
        let lap = 0, good = 0;
        const back = onSeat(s, 0.3, 6.5, Math.PI);
        const turn = () => s.doMeter(`Karting contre Léo : virage ${lap + 1}/3`, 0.6 + lap * 0.1, [0.5, 0.66], (res) => {
          lap++;
          if (res === 'parfait') good++;
          if (lap < 3) { turn(); return; }
          back();
          if (good >= 2) { s.game.audio.pass(); s.game.hud.toast('Vous gagnez ! Léo fera la vaisselle pendant une semaine.'); }
          else { s.game.audio.fail(); s.game.hud.toast('Léo gagne et danse de joie. La vaisselle est pour vous.'); }
        }, { anim: 'sit', y: -0.12, heading: Math.PI });
        turn();
      } });
      // Guitar on its stand.
      const guitar = new THREE.Group();
      const gb = new THREE.Mesh(pastryGeos().cyl, B.mat(0xb5651d, { roughness: 0.35 }));
      gb.scale.set(0.17, 0.08, 0.21); gb.rotation.x = Math.PI / 2; gb.position.y = 0.3; guitar.add(gb);
      const gh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.085, 14), dark);
      gh.rotation.x = Math.PI / 2; gh.position.set(0, 0.36, 0.005); guitar.add(gh);
      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.025), B.mat(0x5d4037)); neck.position.y = 0.75; guitar.add(neck);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.15, 0.025), B.mat(0x3e2723)); head.position.y = 1.07; guitar.add(head);
      guitar.position.set(0.2, 0, 9.65); guitar.rotation.set(0.15, Math.PI, 0);
      B.group.add(guitar);
      B.act({ x: 0.2, z: 8.9, r: 0.8, label: 'Gratter la guitare', act: (s) => {
        const dur = playNotes(s.game, GUITAR, 96, 'triangle', 0.05);
        s.doAction('Mi, do, ré, si… (les quatre accords que vous connaissez)', dur, () => s.game.hud.toast(rand.pick(['Léo : « Joue-nous du Brassens ! »', 'Le voisin tape au plafond.', 'Pas mal ! Vous pourriez jouer sur les quais.'])), { anim: 'sit' });
      } });
      // Pizza boxes, drying rack, posters, fairy lights.
      for (let k = 0; k < 3; k++) B.prop(propGroup(B, 1.7, k * 0.045, 5.4, k * 0.2, 0.022, (add) => add(new THREE.BoxGeometry(0.4, 0.044, 0.4), B.mat(0xd7b98a, { roughness: 0.95 }), 0, 0.022, 0)), { half: [0.2, 0.022, 0.2], mass: 0.3, name: 'un carton de pizza',
        use: { label: 'Manger une part de pizza froide', cond: (ps, p) => !p.data.eaten, act: (s, p) => { p.data.eaten = true; s.heal(8, 'Une part de quatre-fromages froide. Le petit-déjeuner des champions (+8 santé).'); } } });
      for (const x of [2.2, 3.4]) B.box(x - 0.02, 1.0, x + 0.02, 1.4, 0, 1.0, B.mat(0xeeeeee, { metalness: 0.5 }), null, false);
      B.box(2.18, 1.18, 3.42, 1.22, 0.98, 1.0, B.mat(0xeeeeee, { metalness: 0.5 }), null, false);
      [0x1565c0, 0xffffff, 0xe0559a].forEach((c, i) => hangGarment(B, 2.4 + i * 0.4, 0.98, 1.2, 0, c, false));
      const poster = (x, z, rot, draw) => B.plane(x, 1.85, z, 0.6, 0.85, rot, new THREE.MeshStandardMaterial({ map: canvasTex(192, 272, draw), roughness: 0.7 }));
      poster(-4.98, 4.2, Math.PI / 2, (c, w, h) => { c.fillStyle = '#1d3557'; c.fillRect(0, 0, w, h); c.fillStyle = '#e63946'; c.font = 'bold 34px Impact, Helvetica'; c.textAlign = 'center'; c.fillText('LES', w / 2, 70); c.fillText('GONES', w / 2, 110); c.fillStyle = '#f1faee'; c.font = '16px Helvetica'; c.fillText('Tournée 2026', w / 2, 150); c.fillText('Le Transbordeur', w / 2, 175); });
      poster(-2.2, 9.98, Math.PI, (c, w, h) => { c.fillStyle = '#f1faee'; c.fillRect(0, 0, w, h); c.strokeStyle = '#457b9d'; c.lineWidth = 6; c.beginPath(); c.moveTo(60, 0); c.bezierCurveTo(40, 100, 90, 160, 70, h); c.stroke(); c.strokeStyle = '#1d3557'; c.beginPath(); c.moveTo(140, 0); c.bezierCurveTo(160, 90, 120, 180, 150, h); c.stroke(); c.fillStyle = '#e63946'; c.font = 'bold 18px Helvetica'; c.textAlign = 'center'; c.fillText('LYON', w / 2, 30); });
      const bulbs = [];
      for (let k = 0; k <= 30; k++) { const t = k / 30; bulbs.push({ x: 1.1, y: H - 0.12 - Math.sin(t * Math.PI * 3) * 0.12, z: 0.4 + t * 9.2, sx: 0.025, sy: 0.025, sz: 0.025, c: [0xffd54f, 0xff8a65, 0x81d4fa, 0xe0559a][k % 4] }); }
      B.fairy = inst(B, pastryGeos().ball, bulbs, { mat: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.0, vertexColors: false }), cast: false });
      B.fairy.material.emissive = new THREE.Color(0xffe0a0);
      // Wine-crate bookshelf, a backpack, a round rug, the skylight.
      const crate = B.mat(0xc8a46b, { roughness: 0.95 });
      for (const [x0, y0] of [[-4.4, 0], [-3.45, 0], [-3.95, 0.42]]) {
        B.box(x0, 0.08, x0 + 0.9, 0.12, y0, y0 + 0.4, crate, null);
        for (const x of [x0, x0 + 0.86]) B.box(x, 0.08, x + 0.04, 0.48, y0, y0 + 0.4, crate, null, false);
        B.box(x0, 0.08, x0 + 0.9, 0.48, y0, y0 + 0.03, crate, null, false);
        B.box(x0, 0.08, x0 + 0.9, 0.48, y0 + 0.37, y0 + 0.4, crate, null, false);
      }
      B.solid(-4.4, 0, -2.55, 0.5);
      const books = [];
      for (let k = 0; k < 26; k++) {
        const lv = k < 18 ? 0 : 1, i = lv ? k - 18 : k;
        const x = lv ? -3.88 + i * 0.09 : -4.33 + i * 0.095 + (i > 8 ? 0.05 : 0);
        books.push({ x, y: lv * 0.42 + 0.17, z: 0.3, sx: 0.06, sy: 0.22 + (k % 4) * 0.025, sz: 0.24, c: rand.pick([0xc62828, 0x1565c0, 0xf9a825, 0x2e7d32, 0xeceff1, 0x212121, 0x6a1b9a]) });
      }
      inst(B, pastryGeos().box, books, { rough: 0.7 });
      B.prop(propGroup(B, -3.3, 0, 3.9, 0.5, 0.2, (add) => {
        add(new THREE.BoxGeometry(0.32, 0.4, 0.2), B.mat(0x283593, { roughness: 0.8 }), 0, 0.2, 0);
        add(new THREE.BoxGeometry(0.24, 0.16, 0.06), B.mat(0x1a237e, { roughness: 0.8 }), 0, 0.14, 0.12);
      }), { half: [0.16, 0.2, 0.13], mass: 3, name: 'le sac à dos',
        use: { label: 'Fouiller le sac à dos', cond: (ps, p) => !p.data.done, act: (s, p) => { p.data.done = true; s.game.addMoney(3); s.game.audio.cash(); s.game.hud.toast('Un code civil corné, une carte étudiante, un ticket de métro et 3 € en pièces.'); } } });
      const rugT = canvasTex(256, 256, (c, w, h) => { for (let r = 128, k = 0; r > 0; r -= 14, k++) { c.fillStyle = ['#e76f51', '#f4a261', '#e9c46a', '#2a9d8f', '#264653'][k % 5]; c.beginPath(); c.arc(w / 2, h / 2, r, 0, Math.PI * 2); c.fill(); } });
      const rugM = new THREE.Mesh(new THREE.CircleGeometry(1.25, 40), new THREE.MeshStandardMaterial({ map: rugT, roughness: 1 }));
      rugM.rotation.x = -Math.PI / 2; rugM.position.set(-0.4, 0.008, 6.6); rugM.receiveShadow = true;
      B.group.add(rugM);
      B.act({ x: 2.0, z: 4.4, r: 0.8, label: 'Ouvrir le Velux', act: (s) => s.doAction('Vous passez la tête par le Velux…', 2, () => s.game.hud.toast(rand.pick([
        'Les toits de zinc à perte de vue, et Fourvière qui brille au loin.',
        'Un pigeon vous fixe depuis la gouttière. Il a l’air de connaître Léo.',
        'Le voisin d’en face fume à sa fenêtre et vous fait un signe de tête.',
        'Le vent du nord s’engouffre. Vous refermez vite.',
      ])), { anim: 'look', heading: Math.PI / 2 }) });
      B.light(-2, 4, 0xffe8c8, 22); B.light(1.5, 7.5, 0xffd9a8, 18);
    },
  };
}

export const APPARTS = [loftCanut(), haussmann(), studio()];

export { flatFront, sleepAt, cat, walkCat, playNotes, onSeat };
