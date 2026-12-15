// A flat to burgle at night (systems/burglary.js): one room shared by every
// building door of the city, its lights out, the owners asleep in the
// bedroom at the back. Each visit the burglary decides what is there (the
// loot slots below are shown or hidden), who sleeps, and how dark it is.
// Layout in local metres: x across, z from the door inwards.
//  - the hall (z 0-4): the console with the pocket tray, the racing bike;
//  - the living room on the left (x < 0): television, hi-fi on the
//    sideboard, the game console, a painting, the wine rack, the silver;
//  - the kitchen on the right (z 4-9): the espresso machine;
//  - the bedroom behind it (z 10-18): the bed and its sleepers, the
//    jewellery box on the dresser, a watch on the bedside table, the
//    laptop on the desk.

import * as THREE from 'three';
import { woodTexture } from '../world/brands.js';
import { canvasTex } from './homeDefs.js';
import { chair } from './interiorDefs.js';
import { glowMat } from './quartierDefs.js';
import { flatFront } from './appartDefs.js';
import { makeRng } from '../util.js';

// The city at night through the tall windows: roofs, lit windows, the
// basilica's glow far up (painted, dim).
function nightView(seed) {
  const r = makeRng(seed);
  return canvasTex(256, 384, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0b1222'); gr.addColorStop(0.5, '#1b2236'); gr.addColorStop(1, '#2a2622');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 6; k++) {
      const x = k * 46 - 10, top = h * (0.42 + r() * 0.12);
      c.fillStyle = ['#151922', '#1a1d26', '#12151c'][k % 3]; c.fillRect(x, top, 48, h - top);
      for (let j = 0; j < 8; j++) if (r() < 0.25) { c.fillStyle = r() < 0.5 ? '#e8b65a' : '#f4d38c'; c.fillRect(x + 6 + (j % 3) * 13, top + 12 + Math.floor(j / 3) * 26, 7, 12); }
    }
    c.fillStyle = 'rgba(255,230,170,0.55)'; c.beginPath(); c.arc(w * 0.7, h * 0.3, 6, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#d9d3c4'; c.lineWidth = 9; c.strokeRect(0, 0, w, h);
    c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.moveTo(0, h * 0.62); c.lineTo(w, h * 0.62); c.stroke();
  });
}

function canvasArt(seed) {
  const r = makeRng(seed);
  return canvasTex(256, 192, (c, w, h) => {
    const pal = ['#3d405b', '#e07a5f', '#f2cc8f', '#81b29a', '#f4f1de'];
    c.fillStyle = '#d9c7a0'; c.fillRect(0, 0, w, h);
    const sky = c.createLinearGradient(0, 0, 0, h * 0.6); sky.addColorStop(0, '#8fb3c9'); sky.addColorStop(1, '#efe2c4');
    c.fillStyle = sky; c.fillRect(0, 0, w, h * 0.6);
    c.fillStyle = '#5d7a4a'; c.beginPath(); c.moveTo(0, h * 0.62); c.quadraticCurveTo(w * 0.35, h * 0.42, w, h * 0.6); c.lineTo(w, h); c.lineTo(0, h); c.fill();
    for (let k = 0; k < 10; k++) { c.fillStyle = pal[Math.floor(r() * pal.length)]; c.globalAlpha = 0.5 + r() * 0.4; c.fillRect(r() * w, h * 0.5 + r() * h * 0.4, 8 + r() * 30, 4 + r() * 14); }
    c.globalAlpha = 1;
    c.fillStyle = '#f2efe6'; c.fillRect(w * 0.62, h * 0.34, 26, 34); c.fillStyle = '#7a3b2e'; c.beginPath(); c.moveTo(w * 0.62 - 4, h * 0.34); c.lineTo(w * 0.62 + 13, h * 0.24); c.lineTo(w * 0.62 + 30, h * 0.34); c.fill();
  });
}

// A slot of loot: the mesh shown when the flat has it, where to stand to
// take it (acts are added by burglary.js through B.lootSlots).
function slot(B, id, x, z, mesh) {
  B.group.add(mesh);
  mesh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const s = { id, x, z, mesh };
  B.lootSlots.push(s);
  return s;
}

function grp(x, y, z, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  return g;
}

function part(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  g.add(m);
  return m;
}

export function burgleFlat() {
  return {
    id: 'cambriolage', brand: 'immeuble', size: [14, 18], height: 3.2, home: true, noKit: true, noPosters: true, burgle: true,
    welcome: 'Le verrou cède. Un appartement plongé dans le noir, l’horloge du salon qui tique…',
    onEnter(s) { const Bu = s.game.burglary; if (Bu) Bu.onEnter(s); },
    onLeave(s) { const Bu = s.game.burglary; if (Bu) Bu.onLeave(s); },
    update(s, dt) { const Bu = s.game.burglary; if (Bu) Bu.indoor(s, dt); },
    build(B) {
      const { W, D, H } = B;
      B.lootSlots = [];
      const parquet = woodTexture('#7a5232');
      const wall = B.mat(0xe7e1d6, { roughness: 0.9 });
      B.shell({ floor: parquet, floorTile: 2.2, floorRough: 0.55, wallMat: wall, frame: 0x2b2420, ceiling: 0xefebe4, panels: false, signInside: false });
      flatFront(B, wall, 0x2f2a26);
      const wood = B.mat(0x5d4037, { roughness: 0.55 }), dark = B.mat(0x161616, { roughness: 0.35 });
      const white = B.mat(0xf3f1ec, { roughness: 0.5 }), steel = B.mat(0xb0b6ba, { metalness: 0.8, roughness: 0.3 });
      const black = B.mat(0x0b0b0b, { roughness: 0.2, metalness: 0.2 });
      const gold = B.mat(0xc9a227, { metalness: 0.9, roughness: 0.25 });
      // Partitions: living room | kitchen and bedroom; kitchen | bedroom.
      B.wallZ(0, 4, D, wall, [[12.2, 13.4]]);
      B.wallX(9, 1, W / 2, wall, [[1.4, 2.6]]);
      // Tall windows, the city at night beyond (the only light, with the
      // hall's night light and the standby leds).
      const winL = glowMat(nightView(0xb01), 0.22), winR = glowMat(nightView(0xb02), 0.22);
      for (const z of [7.0, 13.5]) B.plane(-W / 2 + 0.04, 1.75, z, 1.3, 2.3, Math.PI / 2, winL);
      B.plane(W / 2 - 0.04, 1.75, 6.5, 1.2, 2.2, -Math.PI / 2, winR);
      B.plane(W / 2 - 0.04, 1.75, 15.0, 1.2, 2.2, -Math.PI / 2, winR);
      const curtain = B.mat(0x5a2430, { roughness: 0.95, side: THREE.DoubleSide });
      for (const z of [7.0, 13.5]) for (const dz of [-0.85, 0.85]) B.box(-W / 2 + 0.06, z + dz - 0.18, -W / 2 + 0.12, z + dz + 0.18, 0.02, 2.95, curtain, null, false);

      // ---- Hall ---------------------------------------------------------------
      B.box(-6.95, 1.2, -6.5, 2.8, 0.8, 0.84, wood, 'obst');
      for (const z of [1.3, 2.7]) B.box(-6.9, z - 0.03, -6.86, z + 0.03, 0, 0.8, wood, null, false);
      {
        const g = grp(-6.7, 0.84, 2.0);
        part(g, new THREE.CylinderGeometry(0.12, 0.09, 0.05, 16), B.mat(0x8d6e63), 0, 0.025, 0);
        part(g, new THREE.BoxGeometry(0.11, 0.02, 0.09), B.mat(0x3e2723, { roughness: 0.6 }), 0.02, 0.06, 0.01, 0, 0.4, 0);
        slot(B, 'portefeuille', -6.0, 2.0, g);
      }
      // A night light by the door, the coat rack.
      const glow = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffb15a, emissiveIntensity: 1.4 });
      part(B.group, new THREE.BoxGeometry(0.06, 0.06, 0.02), glow, 6.9 - 0.02, 0.35, 1.0, 0, -Math.PI / 2, 0);
      B.cyl(6.4, 2.6, 0.03, 0, 1.85, wood, 'obst', 8);
      // The racing bike against the hall wall.
      {
        const g = grp(4.6, 0, 3.55, 0);
        const tyre = new THREE.TorusGeometry(0.33, 0.018, 6, 28), carbon = B.mat(0x1a1a1a, { roughness: 0.3, metalness: 0.4 }), red = B.mat(0xc62828, { roughness: 0.3, metalness: 0.3 });
        part(g, tyre, carbon, -0.5, 0.34, 0, 0, Math.PI / 2 * 0, 0);
        part(g, tyre, carbon, 0.5, 0.34, 0);
        const tube = new THREE.CylinderGeometry(0.018, 0.018, 1, 8);
        part(g, tube, red, 0, 0.62, 0, 0, 0, Math.PI / 2).scale.set(1, 0.62, 1);
        part(g, tube, red, -0.2, 0.5, 0, 0, 0, -0.75).scale.set(1, 0.62, 1);
        part(g, tube, red, 0.25, 0.5, 0, 0, 0, 0.5).scale.set(1, 0.55, 1);
        part(g, new THREE.BoxGeometry(0.24, 0.04, 0.08), carbon, -0.3, 0.86, 0);
        part(g, new THREE.BoxGeometry(0.06, 0.03, 0.42), carbon, 0.48, 0.92, 0);
        B.solid(3.9, 3.3, 5.3, 3.8);
        slot(B, 'velo', 4.6, 2.6, g);
      }

      // ---- Living room (x < 0) ------------------------------------------------------
      // The TV unit on the left wall, the screen on it, the console under it.
      B.box(-7, 9.2, -6.5, 11.8, 0, 0.5, dark, 'obst');
      {
        const g = grp(-6.72, 0.5, 10.5, Math.PI / 2);
        part(g, new THREE.BoxGeometry(1.45, 0.86, 0.06), black, 0, 0.56, 0);
        part(g, new THREE.BoxGeometry(0.3, 0.12, 0.2), black, 0, 0.06, 0);
        const led = part(g, new THREE.BoxGeometry(0.02, 0.02, 0.01), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff2a2a, emissiveIntensity: 2 }), 0.6, 0.16, 0.035);
        led.castShadow = false;
        slot(B, 'tele', -5.9, 10.5, g);
      }
      {
        const g = grp(-6.72, 0.24, 9.7, Math.PI / 2);
        part(g, new THREE.BoxGeometry(0.4, 0.09, 0.3), white, 0, 0.045, 0);
        part(g, new THREE.BoxGeometry(0.15, 0.04, 0.1), black, 0.36, 0.02, 0.05, 0, 0.3, 0);
        slot(B, 'console', -5.9, 9.4, g);
      }
      // The sofa facing it, a coffee table.
      const sofa = B.mat(0x3f4a55, { roughness: 0.95 });
      B.box(-3.2, 9.0, -2.3, 12.0, 0, 0.42, sofa, 'obst');
      B.box(-2.55, 9.0, -2.3, 12.0, 0.42, 0.95, sofa);
      for (let k = 0; k < 3; k++) B.box(-3.18, 9.02 + k, -2.56, 9.98 + k, 0.42, 0.52, sofa);
      B.box(-5.0, 9.7, -4.2, 11.3, 0.36, 0.4, wood, 'obst');
      // Sideboard on the back wall: the hi-fi and the record player on it,
      // the silver in its drawer.
      B.box(-6.6, 17.4, -3.4, 17.95, 0, 0.82, wood, 'obst');
      {
        const g = grp(-5.6, 0.82, 17.66, Math.PI);
        part(g, new THREE.BoxGeometry(0.44, 0.12, 0.34), B.mat(0x2a2a2a, { metalness: 0.6, roughness: 0.3 }), -0.35, 0.06, 0);
        part(g, new THREE.BoxGeometry(0.44, 0.1, 0.34), B.mat(0x9e9e9e, { metalness: 0.8, roughness: 0.25 }), -0.35, 0.17, 0);
        part(g, new THREE.BoxGeometry(0.46, 0.1, 0.36), B.mat(0x6d4c41, { roughness: 0.4 }), 0.25, 0.05, 0);
        part(g, new THREE.CylinderGeometry(0.15, 0.15, 0.01, 24), black, 0.25, 0.105, 0);
        for (const sx of [-1.05, 1.0]) part(g, new THREE.BoxGeometry(0.24, 0.42, 0.24), B.mat(0x3e2723, { roughness: 0.5 }), sx, 0.21, 0);
        slot(B, 'hifi', -5.6, 16.7, g);
      }
      {
        const g = grp(-4.0, 0.82, 17.65, 0);
        part(g, new THREE.BoxGeometry(0.5, 0.14, 0.32), B.mat(0x4e342e, { roughness: 0.4 }), 0, 0.07, 0);
        part(g, new THREE.BoxGeometry(0.46, 0.02, 0.28), B.mat(0xd7d7d7, { metalness: 0.9, roughness: 0.2 }), 0, 0.15, 0);
        slot(B, 'argenterie', -4.0, 16.7, g);
      }
      // The painting above the sofa, on the partition.
      {
        const g = grp(0.37, 1.75, 10.5, -Math.PI / 2);
        part(g, new THREE.BoxGeometry(1.26, 0.96, 0.04), gold, 0, 0, -0.01);
        part(g, new THREE.PlaneGeometry(1.1, 0.8), new THREE.MeshStandardMaterial({ map: canvasArt(0xa27), roughness: 0.7 }), 0, 0, 0.012);
        slot(B, 'tableau', -1.0, 10.5, g);
      }
      // The wine rack by the window: a case of Côte-Rôtie on the floor.
      B.box(-6.95, 14.6, -6.5, 15.8, 0, 1.6, wood, 'obst');
      {
        const r = makeRng(0x71e);
        const bottle = new THREE.CylinderGeometry(0.035, 0.035, 0.3, 8), bm = B.mat(0x1e2b1a, { roughness: 0.15 });
        for (let i = 0; i < 18; i++) { const m = part(B.group, bottle, bm, -6.7, 0.2 + Math.floor(i / 6) * 0.5, 14.75 + (i % 6) * 0.19, 0, 0, Math.PI / 2); m.rotation.y = (r() - 0.5) * 0.1; }
      }
      {
        const g = grp(-6.1, 0, 15.2, 0.2);
        part(g, new THREE.BoxGeometry(0.52, 0.3, 0.36), B.mat(0xb08d57, { roughness: 0.8 }), 0, 0.15, 0);
        const cap = new THREE.CylinderGeometry(0.035, 0.035, 0.06, 8), cm = B.mat(0x7a1020, { roughness: 0.4 });
        for (let i = 0; i < 6; i++) part(g, cap, cm, -0.17 + (i % 3) * 0.17, 0.33, -0.08 + Math.floor(i / 3) * 0.16);
        slot(B, 'vin', -5.4, 15.2, g);
      }
      // A rug, a floor lamp, books.
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.6), B.mat(0x6b2a22, { roughness: 1 }));
      rug.rotation.x = -Math.PI / 2; rug.position.set(-4.4, 0.008, 10.5); rug.receiveShadow = true;
      B.group.add(rug);
      B.cyl(-1.2, 8.4, 0.02, 0, 1.6, dark, null, 6);
      B.cyl(-1.2, 8.4, 0.14, 0, 0.03, dark, null, 16);

      // ---- Kitchen (x > 0, z 4-9) -----------------------------------------------------
      const cab = B.mat(0xe8e6e1, { roughness: 0.4 }), worktop = B.mat(0x2f2c29, { roughness: 0.25 });
      B.box(6.3, 4.4, 7, 8.6, 0, 0.88, cab, 'obst');
      B.box(6.2, 4.4, 7, 8.6, 0.88, 0.92, worktop);
      B.box(6.65, 4.4, 7, 7.6, 1.5, 2.2, cab);
      B.box(6.35, 5.3, 6.85, 5.9, 0.86, 0.93, steel);
      {
        const g = grp(6.62, 0.92, 7.6, -Math.PI / 2);
        part(g, new THREE.BoxGeometry(0.34, 0.4, 0.38), B.mat(0x9ea4a8, { metalness: 0.85, roughness: 0.22 }), 0, 0.2, 0);
        part(g, new THREE.BoxGeometry(0.1, 0.05, 0.12), black, 0, 0.18, 0.22);
        part(g, new THREE.CylinderGeometry(0.05, 0.04, 0.07, 12), white, 0, 0.04, 0.2);
        slot(B, 'expresso', 5.7, 7.6, g);
      }
      // The fridge humming in the corner, a table and two chairs.
      B.box(6.25, 8.65, 7.0, 9.38, 0, 1.95, B.mat(0xdcdcdc, { roughness: 0.3, metalness: 0.2 }), 'obst');
      B.box(2.2, 5.6, 3.4, 6.8, 0.74, 0.78, wood, 'obst');
      chair(B, 1.7, 6.2, 0x37474f, -1);
      chair(B, 3.9, 6.2, 0x37474f, -1);

      // ---- Bedroom (x > 0, z 10-18) ------------------------------------------------
      // The double bed, head on the back wall: the sleepers lie in it
      // (burglary.js), under the duvet.
      B.box(2.4, 14.2, 5.6, 17.9, 0, 0.42, wood, 'obst');
      B.box(2.45, 14.25, 5.55, 17.85, 0.42, 0.55, white);
      B.box(2.4, 17.8, 5.6, 17.95, 0.42, 1.25, wood);
      for (const x of [3.2, 4.8]) B.box(x - 0.45, 17.15, x + 0.45, 17.75, 0.55, 0.68, white);
      const duvetM = B.mat(0x8a9bb5, { roughness: 0.95 });
      B.duvet = B.box(2.42, 14.3, 5.58, 16.95, 0.55, 0.66, duvetM);
      // The sleepers (burglary.js shows one or both): a shape under the
      // duvet, a head on the pillow. Woken, they get up as people.
      B.sleepers = [];
      {
        const skin = B.mat(0xd9a989, { roughness: 0.6 }), hairs = [B.mat(0x3b2a20, { roughness: 0.8 }), B.mat(0x8a5a32, { roughness: 0.8 })];
        const body = new THREE.SphereGeometry(1, 16, 10), headG = new THREE.SphereGeometry(0.1, 14, 10);
        for (const [x, k] of [[3.25, 0], [4.75, 1]]) {
          const g = grp(0, 0, 0);
          const hump = part(g, body, duvetM, x, 0.64, 15.75, 0, (k ? -0.06 : 0.05), 0);
          hump.scale.set(0.3, 0.13, 1.05);
          const sh = part(g, body, duvetM, x, 0.66, 16.75, 0, 0, 0);
          sh.scale.set(0.33, 0.15, 0.3);
          const head = part(g, headG, skin, x + (k ? 0.04 : -0.05), 0.79, 17.28, -1.2, k ? 0.5 : -0.4, 0);
          head.scale.set(1, 1.12, 0.95);
          const hair = part(g, headG, hairs[k], x + (k ? 0.04 : -0.05), 0.8, 17.36, -1.2, 0, 0);
          hair.scale.set(k ? 1.35 : 1.06, k ? 1.0 : 1.1, k ? 1.5 : 0.98);
          g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          g.visible = false;
          B.group.add(g);
          B.sleepers.push(g);
        }
      }
      // Bedside tables: a watch on the right one, a phone charging on the left.
      for (const x of [1.95, 6.05]) B.box(x - 0.3, 17.25, x + 0.3, 17.85, 0, 0.55, wood, 'obst');
      {
        const g = grp(6.05, 0.55, 17.45, 0.6);
        part(g, new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16), gold, 0, 0.006, 0);
        part(g, new THREE.TorusGeometry(0.035, 0.008, 6, 16), B.mat(0x3e2723), 0, 0.01, 0, Math.PI / 2);
        slot(B, 'montre', 6.0, 16.6, g);
      }
      // The dresser on the right wall: the jewellery box on it.
      B.box(6.4, 11.2, 7.0, 13.0, 0, 0.9, wood, 'obst');
      {
        const g = grp(6.68, 0.9, 12.1, -Math.PI / 2);
        part(g, new THREE.BoxGeometry(0.3, 0.13, 0.2), B.mat(0x7a1238, { roughness: 0.5 }), 0, 0.065, 0);
        part(g, new THREE.BoxGeometry(0.31, 0.02, 0.21), gold, 0, 0.135, 0);
        slot(B, 'bijoux', 5.7, 12.1, g);
      }
      // A mirror over it.
      B.plane(6.97, 1.6, 12.1, 1.0, 0.9, -Math.PI / 2, B.mat(0xb8c4cc, { metalness: 0.95, roughness: 0.05 }));
      // The desk under the window with the laptop.
      B.box(4.2, 9.62, 5.6, 10.4, 0.74, 0.78, wood, 'obst');
      for (const [x, z] of [[4.25, 9.67], [5.55, 9.67], [4.25, 10.35], [5.55, 10.35]]) B.box(x - 0.03, z - 0.03, x + 0.03, z + 0.03, 0, 0.74, wood, null, false);
      {
        const g = grp(4.9, 0.78, 10.05, 0);
        part(g, new THREE.BoxGeometry(0.34, 0.02, 0.24), B.mat(0x8f969b, { metalness: 0.8, roughness: 0.3 }), 0, 0.01, 0);
        part(g, new THREE.BoxGeometry(0.34, 0.22, 0.01), B.mat(0x8f969b, { metalness: 0.8, roughness: 0.3 }), 0, 0.12, -0.12, -0.25);
        const sl = part(g, new THREE.BoxGeometry(0.004, 0.004, 0.004), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.5 }), 0.14, 0.022, 0.1);
        sl.castShadow = false;
        slot(B, 'ordinateur', 4.9, 11.1, g);
      }
      // A wardrobe on the partition.
      B.box(1.0, 14.0, 1.6, 16.4, 0, 2.3, wood, 'obst');

      // The light: the windows and the night light only (burglary.js may
      // switch the ceiling on).
      B.light(-3.5, 6, 0x8fa6d6, 4.5);
      B.light(4, 14.5, 0x8fa6d6, 4);
      B.light(3, 2, 0xffb15a, 5);
      B.dayLights = [{ x: -3.5, z: 8, color: 0xffe8c8, intensity: 26 }, { x: 4, z: 14, color: 0xffe8c8, intensity: 24 }, { x: 3, z: 6, color: 0xffe8c8, intensity: 22 }];
      B.nightLights = B.lights.slice();
      for (const [x, z] of [[-3, 6], [-4, 13], [3, 6], [3.5, 12], [0, 2]]) B.spot(x, z);
      // The owners once awake: where each gets out of bed (burglary.js).
      B.residents = [
        { k: 0, x: 2.0, z: 15.4, bed: { x: 3.25, z: 16.2 }, name: 'Le propriétaire', outfit: { top: 0x5c6b8a, bottom: 0x5c6b8a, legs: 'pants', jacket: null, bag: null, hat: null } },
        { k: 1, x: 6.0, z: 15.4, bed: { x: 4.75, z: 16.2 }, name: 'La propriétaire', outfit: { female: true, top: 0xd8b4c8, bottom: 0xd8b4c8, legs: 'pants', jacket: null, bag: null, hat: null } },
      ];
    },
  };
}

export const BURGLE = burgleFlat();
