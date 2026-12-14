// Dragées Brachet, rue de la Martinière: an old canut workshop at the foot
// of the Croix-Rousse slopes where Raymond Brachet still coats almonds in
// pink sugar, as his father did. High ceiling on oak beams, tall windows,
// red tommettes. Two copper pans turn on their stands (the second only once
// fitted), the roaster drum at the back, the marble table, the packing
// bench, the pallet of finished boxes by the door and the sacks of sugar and
// almonds at the back, both showing what there is. The ledger desk by the
// door runs the business (systems/fabrique.js). Layout in local metres: x
// across, z from the door inwards.

import * as THREE from 'three';
import { canvasTex } from './homeDefs.js';
import { chair } from './interiorDefs.js';
import { inst, glowMat } from './quartierDefs.js';
import { flatFront } from './appartDefs.js';
import { makeRng } from '../util.js';

const PINK = 0xe0507f;
export const FAB_BOXES = 60; // (the pallet's places: fabrique.js caps the stock here)
export const FAB_SACKS = 10;

function tommettes() {
  const r = makeRng(0x70e7);
  const t = canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = '#5b2a1c'; c.fillRect(0, 0, w, h);
    const R = 30, dx = R * Math.sqrt(3), dy = R * 1.5;
    for (let row = -1; row < h / dy + 1; row++) {
      for (let col = -1; col < w / dx + 1; col++) {
        const cx = col * dx + (row % 2 ? dx / 2 : 0), cy = row * dy;
        const k = 0.8 + r() * 0.35;
        c.fillStyle = `rgb(${Math.round(150 * k)},${Math.round(62 * k)},${Math.round(40 * k)})`;
        c.beginPath();
        for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; c.lineTo(cx + Math.cos(a) * (R - 2), cy + Math.sin(a) * (R - 2)); }
        c.closePath(); c.fill();
        c.fillStyle = `rgba(255,220,190,${r() * 0.08})`; c.fill();
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function plaster() {
  const r = makeRng(0x91a5);
  const t = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#e8dcc6'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 500; k++) { c.fillStyle = `rgba(${r() < 0.5 ? '120,100,80' : '255,250,240'},${r() * 0.06})`; c.fillRect(r() * w, r() * h, 2 + r() * 10, 2 + r() * 10); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 2);
  return t;
}

function board(lines, title) {
  return canvasTex(512, 320, (c, w, h) => {
    c.fillStyle = '#26302b'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#6d4c33'; c.lineWidth = 14; c.strokeRect(0, 0, w, h);
    c.fillStyle = '#f3efe2'; c.font = 'bold 34px Georgia, serif'; c.textAlign = 'center'; c.fillText(title, w / 2, 52);
    c.font = '28px Georgia, serif'; c.textAlign = 'left';
    lines.forEach((l, i) => c.fillText(l, 34, 110 + i * 46));
  });
}

// A copper coating pan on its stand, tilted, with almonds inside: returns
// the group that turns.
function turbine(B, x, z, copper, steel, almonds) {
  B.cyl(x, z, 0.32, 0, 0.82, steel, 'obst', 14);
  B.box(x - 0.42, z - 0.3, x + 0.42, z + 0.3, 0.82, 1.05, steel, null);
  const pivot = new THREE.Group();
  pivot.position.set(x, 1.12, z);
  pivot.rotation.x = -0.6; // (its mouth up and toward the room's middle)
  pivot.rotation.z = x < 0 ? -0.35 : 0.35;
  const pan = new THREE.Group();
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.58, 28, 14, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58), copper);
  bowl.position.y = 0.58;
  bowl.material.side = THREE.DoubleSide;
  bowl.castShadow = true;
  pan.add(bowl);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.57, 0.025, 6, 32), copper);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.58 + 0.58 * Math.cos(Math.PI * 0.42);
  pan.add(rim);
  // The almonds in the bottom of the pan (they turn with it).
  const r = makeRng(Math.round(x * 100 + z * 7) >>> 0);
  const geo = new THREE.SphereGeometry(1, 7, 5);
  const im = new THREE.InstancedMesh(geo, almonds, 70);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.34;
    const y = 0.58 - Math.sqrt(Math.max(0, 0.55 * 0.55 - rr * rr)) + 0.04 + r() * 0.05;
    m.compose(p.set(Math.cos(a) * rr, y, Math.sin(a) * rr), q.setFromEuler(e.set(r() * 3, r() * 3, 0)), s.set(0.022, 0.015, 0.03));
    im.setMatrixAt(i, m);
  }
  pan.add(im);
  pivot.add(pan);
  B.group.add(pivot);
  return { pivot, pan };
}

export function fabrique() {
  return {
    id: 'fabrique', brand: 'fabrique', size: [16, 18], height: 4.6, noKit: true, noPosters: true,
    street: { poi: 'fabrique', facade: 'door' },
    welcome: 'l’ancien atelier de canuts où Raymond Brachet enrobe encore ses amandes de sucre rose, comme son père en 1932.',
    onEnter(s) { const F = s.game.fabrique; if (F) F.onEnter(s); },
    onLeave(s) { const F = s.game.fabrique; if (F) F.onLeave(s); },
    update(s, dt) { const F = s.game.fabrique; if (F) F.indoor(s, dt); },
    build(B) {
      const { W, D, H } = B;
      const floor = tommettes();
      const wall = B.mat(0xffffff, { map: plaster(), roughness: 0.95 });
      B.shell({ floor, floorTile: 2.2, floorRough: 0.7, wallMat: wall, frame: 0x4a1426, ceiling: 0xd9ccb4, panels: false, signInside: false });
      flatFront(B, wall, 0x4a1426);
      const oak = B.mat(0x6b4a2e, { roughness: 0.8 }), steel = B.mat(0x4b5258, { metalness: 0.6, roughness: 0.45 });
      const copper = new THREE.MeshStandardMaterial({ color: 0xc8744a, metalness: 1, roughness: 0.28 });
      const pinkM = new THREE.MeshStandardMaterial({ color: PINK, roughness: 0.35 });
      const almond = new THREE.MeshStandardMaterial({ color: PINK, roughness: 0.4 });
      B.almondMat = almond;

      // The beams of a canut ceiling, the joists across them.
      for (let z = 2; z < D; z += 2.2) B.box(-W / 2, z - 0.14, W / 2, z + 0.14, H - 0.36, H, oak, null, false);
      B.box(-0.18, 0, 0.18, D, H - 0.5, H - 0.36, oak, null, false);
      // Tall windows at the back (painted daylight, the slopes beyond).
      const view = canvasTex(256, 512, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#cfe0ec'); gr.addColorStop(0.55, '#e9e2d2'); gr.addColorStop(0.56, '#b49a7a'); gr.addColorStop(1, '#8a7258');
        c.fillStyle = gr; c.fillRect(0, 0, w, h);
        for (let k = 0; k < 7; k++) { c.fillStyle = ['#d8b98f', '#c99d73', '#e5cfa6', '#bf8f68'][k % 4]; c.fillRect(k * 40 - 10, h * 0.36 + (k % 3) * 18, 44, h * 0.3); c.fillStyle = 'rgba(40,40,50,0.5)'; for (let j = 0; j < 3; j++) c.fillRect(k * 40 - 2, h * 0.4 + (k % 3) * 18 + j * 34, 10, 16); }
        c.strokeStyle = '#efe9dc'; c.lineWidth = 10; c.strokeRect(0, 0, w, h); c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); for (let j = 1; j < 4; j++) { c.moveTo(0, h * j / 4); c.lineTo(w, h * j / 4); } c.stroke();
      });
      const winMat = glowMat(view, 0.85);
      for (const x of [-4.8, 0, 4.8]) B.plane(x, 2.5, D - 0.04, 1.7, 3.2, Math.PI, winMat);
      // The founder's sign high on the left wall, the price list of 1932.
      const sign = canvasTex(1024, 192, (c, w, h) => {
        c.fillStyle = '#4a1426'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#d6b36a'; c.lineWidth = 8; c.strokeRect(10, 10, w - 20, h - 20);
        c.fillStyle = '#f3e3c3'; c.font = 'italic bold 84px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('Dragées Brachet', w / 2, h / 2 - 12);
        c.font = '30px Georgia, serif'; c.fillText('PRALINES ROSES · AMANDES · DEPUIS 1932', w / 2, h - 34);
      });
      B.plane(-W / 2 + 0.04, 3.55, 9, 5, 0.94, Math.PI / 2, new THREE.MeshStandardMaterial({ map: sign, roughness: 0.6 }));

      // -- The two copper pans along the left wall (the second fitted later).
      const t1 = turbine(B, -5.6, 7.6, copper, steel, almond);
      const t2 = turbine(B, -5.6, 11.4, copper, steel, almond);
      B.turbines = [t1, t2];
      // (the place of the second one, empty until it is fitted)
      B.t2Base = B.box(-6.1, 10.9, -5.1, 11.9, 0, 0.04, steel, null, false);
      // The gas burners under the pans glow while they work.
      B.flame = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, emissive: 0xff7a2a, emissiveIntensity: 0 });
      for (const z of [7.6, 11.4]) { const f = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 6, 18), B.flame); f.rotation.x = Math.PI / 2; f.position.set(-5.6, 0.86, z - 0.42); B.group.add(f); }
      // -- The roaster at the back: a drum on its frame, the fire under it.
      B.box(-6.6, 14.6, -4.6, 16.6, 0, 0.5, steel, 'obst');
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.3, 24), B.mat(0x2b2b2b, { metalness: 0.7, roughness: 0.35 }));
      drum.rotation.z = Math.PI / 2; drum.position.set(-5.6, 1.1, 15.6); drum.castShadow = true;
      B.group.add(drum);
      B.drum = drum;
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, H - 1.7, 10), steel);
      hood.position.set(-5.6, 1.7 + (H - 1.7) / 2, 16.2); B.group.add(hood);
      const fire = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.5), B.flame);
      fire.position.set(-5.6, 0.55, 15.6); B.group.add(fire);

      // -- The marble table in the middle, a heap of pink pralines on it.
      const marble = canvasTex(256, 256, (c, w, h) => {
        const r = makeRng(0x3a7b);
        c.fillStyle = '#f2efe9'; c.fillRect(0, 0, w, h);
        c.strokeStyle = 'rgba(120,115,110,0.35)'; c.lineWidth = 1.5;
        for (let k = 0; k < 9; k++) { c.beginPath(); let x = r() * w, y = 0; c.moveTo(x, y); while (y < h) { x += (r() - 0.5) * 30; y += 12; c.lineTo(x, y); } c.stroke(); }
      });
      B.box(-1.6, 8, 1.6, 10.6, 0.86, 0.94, new THREE.MeshStandardMaterial({ map: marble, roughness: 0.25 }), 'obst');
      for (const [x, z] of [[-1.45, 8.15], [1.45, 8.15], [-1.45, 10.45], [1.45, 10.45]]) B.box(x - 0.06, z - 0.06, x + 0.06, z + 0.06, 0, 0.86, steel, null, false);
      {
        const r = makeRng(0x51e4), items = [];
        for (let i = 0; i < 260; i++) {
          const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.55;
          const y = 0.95 + Math.max(0, 0.16 * (1 - rr / 0.55)) * r();
          items.push({ x: -0.4 + Math.cos(a) * rr * 1.3, y, z: 9.3 + Math.sin(a) * rr, rx: r() * 3, ry: r() * 3, sx: 0.022, sy: 0.015, sz: 0.03 });
        }
        inst(B, new THREE.SphereGeometry(1, 7, 5), items, { mat: pinkM, cast: false });
      }
      B.box(0.6, 8.9, 1.3, 9.7, 0.94, 0.99, B.mat(0xb08d57, { roughness: 0.5 }), null, false); // (a tray of plain almonds)
      // -- The packing bench on the right, open boxes and a roll of ribbon.
      B.box(5.4, 6.2, 7.8, 10.2, 0.85, 0.92, oak, 'obst');
      for (const [x, z] of [[5.5, 6.3], [7.7, 6.3], [5.5, 10.1], [7.7, 10.1]]) B.box(x - 0.05, z - 0.05, x + 0.05, z + 0.05, 0, 0.85, oak, null, false);
      const boxGeo = new THREE.BoxGeometry(0.26, 0.09, 0.18);
      const boxTex = canvasTex(128, 96, (c, w, h) => {
        c.fillStyle = '#d64a7a'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#fff4f7'; c.fillRect(0, h * 0.38, w, h * 0.22);
        c.fillStyle = '#7a1238'; c.font = 'italic bold 18px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Brachet', w / 2, h / 2 + 1);
      });
      const boxMat = new THREE.MeshStandardMaterial({ map: boxTex, roughness: 0.55 });
      inst(B, boxGeo, [6.0, 6.6, 7.2].flatMap((x, i) => [{ x, y: 0.97, z: 7.2 + i * 0.4, ry: 0.1 * i }, { x: x - 0.1, y: 0.97, z: 8.6 + i * 0.3, ry: -0.2 }]), { mat: boxMat });
      chair(B, 6.6, 5.6, 0x5a3b26, Math.PI);
      // -- The pallet of finished boxes by the door (fabrique.js sets the count).
      B.box(3.9, 2.2, 7.1, 4.4, 0, 0.14, oak, 'obst');
      {
        const items = [];
        for (let layer = 0; layer < 5; layer++) for (let i = 0; i < 12; i++) {
          const cx = i % 4, cz = Math.floor(i / 4);
          items.push({ x: 4.3 + cx * 0.78, y: 0.19 + layer * 0.095, z: 2.6 + cz * 0.7, ry: (layer % 2) * 0.04, sx: 2.6, sy: 1, sz: 3.4 });
        }
        B.pallet = inst(B, boxGeo, items, { mat: boxMat });
        B.pallet.count = 0;
      }
      // -- Sacks of sugar and almonds on the pallet at the back right.
      B.box(4.4, 14.2, 7.4, 16.8, 0, 0.14, oak, 'obst');
      {
        const sackTex = canvasTex(128, 128, (c, w, h) => {
          c.fillStyle = '#e8dcc0'; c.fillRect(0, 0, w, h);
          c.fillStyle = '#3e5f8a'; c.font = 'bold 22px Helvetica, Arial'; c.textAlign = 'center'; c.fillText('SUCRE', w / 2, 52); c.font = 'bold 15px Helvetica, Arial'; c.fillText('25 KG', w / 2, 80);
        });
        const items = [];
        for (let i = 0; i < FAB_SACKS; i++) {
          const layer = Math.floor(i / 4), k = i % 4;
          items.push({ x: 5.2 + (k % 2) * 1.3, y: 0.3 + layer * 0.3, z: 14.9 + Math.floor(k / 2) * 1.1, ry: (i * 0.37) % 0.3, sx: 1, sy: 1, sz: 1 });
        }
        const sackGeo = new THREE.BoxGeometry(1.05, 0.3, 0.7, 4, 2, 3);
        const pos = sackGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const k = 1 - 0.25 * (Math.abs(x) / 0.52) ** 2; pos.setY(i, y * k); pos.setZ(i, z * (1 - 0.1 * (Math.abs(x) / 0.52) ** 2)); }
        sackGeo.computeVertexNormals();
        B.sacks = inst(B, sackGeo, items, { mat: new THREE.MeshStandardMaterial({ map: sackTex, roughness: 0.95 }) });
        B.sacks.count = 0;
      }
      // -- The ledger desk by the door, the slate with the day's figures.
      B.box(-7.7, 1.6, -5.9, 3.4, 0.74, 0.79, oak, 'obst');
      for (const [x, z] of [[-7.6, 1.7], [-6.0, 1.7], [-7.6, 3.3], [-6.0, 3.3]]) B.box(x - 0.04, z - 0.04, x + 0.04, z + 0.04, 0, 0.74, oak, null, false);
      B.box(-7.2, 2.2, -6.6, 2.9, 0.79, 0.83, B.mat(0x5d2a1a, { roughness: 0.6 }), null, false); // (the ledger)
      chair(B, -6.2, 2.5, 0x3b2a1c, -Math.PI / 2);
      B.slateCanvas = null;
      B.slate = B.plane(-W / 2 + 0.05, 1.85, 2.5, 1.6, 1.0, Math.PI / 2, new THREE.MeshStandardMaterial({ map: board(['Atelier à vendre', 'S’adresser à M. Brachet'], 'Dragées Brachet'), roughness: 0.9 }));
      B.board = board;

      B.light(0, 5, 0xffe9c8, 34);
      B.light(-3, 12, 0xffe0b8, 30);
      B.light(4, 13, 0xffe9c8, 28);
      for (const [x, z] of [[-2, 4], [2, 4], [0, 8], [-3, 12], [3, 12], [0, 15]]) B.spot(x, z);

      // Raymond, the dragée maker, at his pans (fabrique.js moves him).
      B.npc('cook', -4.5, 8.2, -Math.PI / 2, { name: 'Raymond Brachet', anim: 'work', data: { fab: true }, outfit: { top: 0xf4f1ea, jacket: null, bottom: 0x2c2c2c, legs: 'pants', bag: null, hat: null, hairStyle: 'bald', hair: 0xcfcfcf, beard: false } });

      // What the ledger, the pallet and the sacks do: fabrique.js.
      B.act({ x: -5.4, z: 2.5, r: 1.1, label: (s) => s.game.fabrique.deskLabel(), act: (s) => s.game.fabrique.desk(s) });
      B.act({ x: 5.5, z: 1.6, r: 1.3, cond: (s) => s.game.fabrique.owned && s.game.fabrique.prod > 0, label: (s) => s.game.fabrique.palletLabel(), act: (s) => s.game.fabrique.takeBoxes(s) });
      B.act({ x: -4.4, z: 9.6, r: 1.0, cond: (s) => s.game.fabrique.owned, label: 'Goûter une praline rose', act: (s) => { s.heal(3, 'Croquante, le cœur d’amande encore tiède. Raymond vous regarde faire.'); } });
    },
  };
}

export const FABRIQUE = fabrique();
