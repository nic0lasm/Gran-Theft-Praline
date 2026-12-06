// The Fnac on the north side of Place Bellecour, next to the McDo (a new
// game starts on the pavement between the two). A real store on three
// floors joined by escalators and a lift:
//  - ground floor: anti-theft gates, the café by the exit, the ticket office,
//    phones, sound and photo, the click & collect counter, the tills;
//  - first floor: the bookshop (novels, crime, SF, paperbacks), comics and
//    manga, Fnac Kids, stationery, the authors' forum and an exhibition;
//  - second floor: vinyl, CDs, films, gaming, VR, retro arcade, computers,
//    the TV wall and the after-sales desk.
// Layout in local metres: x across, z from the door inwards; each floor is a
// strip of the room (see RoomBuilder.zone).

import * as THREE from 'three';
import { woodTexture, tileTexture, posterTexture } from '../world/brands.js';
import { rand, formatMoney, makeRng } from '../util.js';
import { canvasTex, textBoard, windowView } from './homeDefs.js';
import { table, chair, dining, screen, propGroup, coffeeCup, laptop, revealPralines, productMenu, STAFF } from './interiorDefs.js';
import { inst, hplane, glowMat, glass, menu } from './quartierDefs.js';

const YEL = '#e1a925', BLK = '#1a1a1a';
const wrapped = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const UNIT = new THREE.BoxGeometry(1, 1, 1);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export const BOOK_COLORS = ['#c62828', '#283593', '#2e7d32', '#f9a825', '#6a1b9a', '#eeeeee', '#37474f', '#ef6c00', '#00838f', '#5d4037', '#ad1457', '#1b1b1b', '#f5f0e1', '#f5f0e1'];
const MANGA = ['#e53935', '#fdd835', '#1e88e5', '#ffffff', '#ffffff', '#212121', '#8e24aa', '#43a047', '#fb8c00', '#ec407a'];
const KIDS = ['#ff7043', '#ffca28', '#66bb6a', '#29b6f6', '#ab47bc', '#ef5350', '#ffee58'];
const GAMES = ['#0d47a1', '#1565c0', '#2e7d32', '#b71c1c', '#111111', '#111111', '#ffffff', '#4a148c'];
const PAPER = ['#f8bbd0', '#b3e5fc', '#c8e6c9', '#fff59d', '#d1c4e9', '#212121', '#ffccbc', '#e0e0e0'];

// ---- Textures -------------------------------------------------------------
export function textTex(text, bg, fg, w = 512, h = 96, font = 'bold $px Helvetica, Arial, sans-serif') {
  return canvasTex(w, h, (c) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    let px = Math.round(h * 0.52);
    c.font = font.replace('$', px);
    while (c.measureText(text).width > w - 28 && px > 10) { px -= 2; c.font = font.replace('$', px); }
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 2);
  });
}

// Escalator steps: grooved treads, the yellow edge of each step.
function stepsTex() {
  return wrapped(canvasTex(64, 64, (c, w, h) => {
    c.fillStyle = '#55595d'; c.fillRect(0, 0, w, h);
    for (let x = 1; x < w; x += 4) { c.fillStyle = '#303336'; c.fillRect(x, 0, 2, h); }
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.3, 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f2c200'; c.fillRect(0, h - 3, w, 3); c.fillRect(0, 0, 4, h); c.fillRect(w - 4, 0, 4, h);
  }));
}

// Looking down the escalator well: the steps sink into the dark.
function wellDownTex() {
  return canvasTex(128, 256, (c, w, h) => {
    for (let y = 0; y < h; y += 10) {
      const k = y / h, v = Math.round(12 + 70 * k * k);
      c.fillStyle = `rgb(${v},${v + 2},${v + 5})`; c.fillRect(0, y, w, 10);
      c.fillStyle = `rgba(242,194,0,${0.75 * k})`; c.fillRect(0, y + 9, w, 1);
    }
    c.fillStyle = 'rgba(0,0,0,0.85)'; c.fillRect(w * 0.47, 0, w * 0.06, h);
    c.fillStyle = 'rgba(0,0,0,0.9)'; c.fillRect(0, 0, w * 0.05, h); c.fillRect(w * 0.95, 0, w * 0.05, h);
  });
}

// Looking up the well: the floor above, its light.
function wellUpTex() {
  return canvasTex(128, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#7d776e'); gr.addColorStop(0.55, '#2b2a28'); gr.addColorStop(1, '#101010');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,246,226,0.9)'; c.fillRect(w * 0.18, h * 0.06, w * 0.64, h * 0.08);
    c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(w * 0.1, h * 0.25, w * 0.8, 3);
  });
}

// Many coloured spines in a row (CDs, DVDs seen from the aisle).
function spinesTex(palette, seed, n = 90, label = null) {
  const rng = makeRng(seed);
  return wrapped(canvasTex(512, 64, (c, w, h) => {
    let x = 0;
    while (x < w) {
      const sw = 3 + Math.floor(rng() * 4);
      c.fillStyle = palette[Math.floor(rng() * palette.length)];
      c.fillRect(x, 4 + rng() * 4, sw - 1, h);
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(x + 1, 14 + rng() * 20, Math.max(1, sw - 3), 6);
      x += sw;
    }
    if (label) { c.fillStyle = YEL; c.fillRect(0, h - 8, w, 8); }
    void n;
  }));
}

function lockersTex() {
  return canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#2b2b2b'; c.fillRect(0, 0, w, h);
    let n = 101;
    for (let r = 0; r < 4; r++) {
      for (let k = 0; k < 8; k++) {
        const x = 6 + k * 63, y = 6 + r * 62;
        c.fillStyle = r === 1 && k === 3 ? '#1a1a1a' : '#cfd3d6'; c.fillRect(x, y, 57, 56);
        c.fillStyle = '#9ea4a8'; c.fillRect(x + 46, y + 24, 6, 10);
        c.fillStyle = '#333'; c.font = 'bold 13px Helvetica, Arial'; c.fillText(String(n++), x + 6, y + 18);
      }
    }
    c.fillStyle = YEL; c.fillRect(196, 70, 57, 56);
    c.fillStyle = '#111'; c.font = 'bold 12px Helvetica'; c.fillText('RETRAIT', 200, 96); c.fillText('24/7', 210, 112);
  });
}

// A comic page for the exhibition (made-up panels, speech bubbles).
function comicTex(seed, title) {
  const rng = makeRng(seed);
  return canvasTex(384, 264, (c, w, h) => {
    c.fillStyle = '#fbf8ef'; c.fillRect(0, 0, w, h);
    const rows = 2, cols = 3, pw = (w - 16) / cols, ph = (h - 40) / rows;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const x = 8 + k * pw, y = 30 + r * ph;
        c.fillStyle = `hsl(${Math.floor(rng() * 360)},45%,${70 + rng() * 15}%)`; c.fillRect(x + 3, y + 3, pw - 6, ph - 6);
        // A figure.
        c.fillStyle = '#2b2b2b';
        const fx = x + 20 + rng() * (pw - 50), fy = y + ph - 14;
        c.fillRect(fx, fy - 34, 12, 30); c.beginPath(); c.arc(fx + 6, fy - 42, 9, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#e0559a'; c.fillRect(fx - 2, fy - 30, 16, 14);
        // Speech bubble.
        c.fillStyle = '#fff'; c.beginPath(); c.ellipse(x + pw * 0.6, y + 22, pw * 0.3, 13, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#222'; c.lineWidth = 1.5; c.stroke();
        c.fillStyle = '#222'; c.font = 'bold 9px Helvetica'; c.textAlign = 'center';
        c.fillText(['PRALINES !', 'GONE !', 'TRABOULE ?', 'MACHIN...', 'OUAH !', 'VITE !'][Math.floor(rng() * 6)], x + pw * 0.6, y + 25);
        c.textAlign = 'left';
        c.strokeStyle = '#111'; c.lineWidth = 3; c.strokeRect(x + 3, y + 3, pw - 6, ph - 6);
      }
    }
    c.fillStyle = '#111'; c.font = 'bold 17px Georgia, serif'; c.fillText(title, 10, 21);
  });
}

function kidsCarpetTex() {
  return canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#7cc4e8'; c.fillRect(0, 0, w, h);
    const cols = ['#ffd54f', '#ef5350', '#66bb6a', '#ab47bc', '#ff8a65'];
    for (let k = 0; k < 26; k++) { c.fillStyle = cols[k % 5]; c.beginPath(); c.arc((k * 97) % w, (k * 57) % h, 14 + (k % 4) * 6, 0, Math.PI * 2); c.fill(); }
    c.strokeStyle = '#555'; c.lineWidth = 18; c.beginPath(); c.moveTo(20, 200); c.bezierCurveTo(160, 40, 340, 260, 500, 60); c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.setLineDash([10, 10]); c.beginPath(); c.moveTo(20, 200); c.bezierCurveTo(160, 40, 340, 260, 500, 60); c.stroke();
  });
}

function sheetTex() {
  return canvasTex(256, 192, (c, w, h) => {
    c.fillStyle = '#fdfdfb'; c.fillRect(0, 0, w, h);
    const cols = ['#1565c0', '#111', '#c62828', '#2e7d32', '#6a1b9a', '#ef6c00'];
    for (let k = 0; k < 22; k++) {
      c.strokeStyle = cols[k % cols.length]; c.lineWidth = 1 + (k % 3);
      c.beginPath();
      let x = 10 + (k * 37) % 200, y = 14 + (k * 23) % 160;
      c.moveTo(x, y);
      for (let j = 0; j < 6; j++) { x += 6 + ((k * j) % 9); y += ((j % 2) ? -8 : 8); c.lineTo(x, y); }
      c.stroke();
    }
    c.fillStyle = '#c62828'; c.font = 'italic 20px "Comic Sans MS", cursive'; c.fillText('Gnafron était là', 40, 120);
  });
}

function muralTex() {
  return canvasTex(1024, 128, (c, w, h) => {
    c.fillStyle = BLK; c.fillRect(0, 0, w, h);
    c.fillStyle = YEL; c.fillRect(0, h - 10, w, 10);
    c.fillStyle = YEL; c.font = 'bold 54px Helvetica, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('AGITATEUR DE CURIOSITÉ', w / 2, h / 2 - 6);
  });
}

// ---- Fittings ---------------------------------------------------------------
// A double-sided department sign hanging from the ceiling. rot 0: readable
// from ±z, rot PI/2: readable from ±x.
export function hangSign(B, x, z, text, opts = {}) {
  const { w = 3.2, h = 0.5, y = B.H - 1.1, rot = 0, bg = BLK, fg = YEL } = opts;
  const t = textTex(text, bg, fg, Math.min(1024, Math.round(128 * w / h)), 128);
  const m = glowMat(t, 0.45);
  const g = new THREE.Group();
  for (const r of [0, Math.PI]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.rotation.y = r;
    p.position.z = r ? -0.013 : 0.013;
    g.add(p);
  }
  g.add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, h + 0.05, 0.02), B.mat(0x111111)));
  g.position.set(x, y, z);
  g.rotation.y = rot;
  B.group.add(g);
  const cable = B.mat(0x222222);
  for (const s of [-1, 1]) B.cyl(x + Math.cos(rot) * s * w * 0.4, z - Math.sin(rot) * s * w * 0.4, 0.006, y + h / 2, B.H, cable, null, 4);
}

// A wall panel with text (on a wall facing `rot`).
function wallText(B, x, y, z, w, h, rot, text, bg = BLK, fg = YEL, k = 0.35) {
  const t = textTex(text, bg, fg, Math.min(1024, Math.round(128 * w / h)), 128);
  return B.plane(x, y, z, w, h, rot, glowMat(t, k));
}

// A bookcase full of books (instanced; each book can be knocked off, shot
// or pocketed like any shelf product). Along x if wider than deep.
// sides: 0 both faces, 1 the +z (or +x) face, -1 the -z (or -x) face.
export function bookcase(B, x0, z0, x1, z1, h, opts = {}) {
  const { sides = 0, frame = 0x262626, palette = BOOK_COLORS, seed = 1, bookH = [0.2, 0.3], spine = [0.028, 0.06], depth = [0.15, 0.2], name = 'un livre', pitch = 0.4, solid = 'obst', strip = null, fragile = false, mat = null } = opts;
  const rng = makeRng(seed);
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  const a0 = alongX ? z0 : x0, a1 = alongX ? z1 : x1; // across
  const fm = B.mat(frame, { roughness: 0.55 });
  const box = (u0, v0, u1, v1, y0, y1, mat, sol = null, cast = true) => (alongX ? B.box(u0, v0, u1, v1, y0, y1, mat, sol, cast) : B.box(v0, u0, v1, u1, y0, y1, mat, sol, cast));
  const u0 = alongX ? x0 : z0, u1 = alongX ? x1 : z1;
  box(u0, a0, u1, a1, 0, 0.1, B.mat(0x111111), solid);
  const back = sides === 0 ? (a0 + a1) / 2 : sides > 0 ? a0 + 0.03 : a1 - 0.03;
  box(u0, back - 0.02, u1, back + 0.02, 0.1, h, fm, null, false);
  box(u0, a0, u0 + 0.03, a1, 0.1, h, fm);
  box(u1 - 0.03, a0, u1, a1, 0.1, h, fm);
  const levels = Math.max(1, Math.floor((h - 0.15) / pitch));
  const faces = sides === 0 ? [-1, 1] : [sides];
  const n = Math.ceil(len / spine[0]) * levels * faces.length;
  const im = new THREE.InstancedMesh(UNIT, mat || new THREE.MeshStandardMaterial({ roughness: 0.75 }), n);
  const stripM = strip ? B.mat(strip, { roughness: 0.4 }) : null;
  let k = 0;
  for (let lv = 0; lv < levels; lv++) {
    const y = 0.1 + lv * pitch;
    box(u0, a0, u1, a1, y, y + 0.022, fm, null, false);
    if (stripM) for (const f of faces) box(u0, f > 0 ? a1 - 0.012 : a0, u1, f > 0 ? a1 : a0 + 0.012, y - 0.02, y + 0.022, stripM, null, false);
    for (const f of faces) {
      let u = 0.05;
      while (u < len - 0.06 && k < n) {
        const ww = spine[0] + rng() * (spine[1] - spine[0]);
        const hh = Math.min(pitch - 0.05, bookH[0] + rng() * (bookH[1] - bookH[0]));
        const dd = depth[0] + rng() * (depth[1] - depth[0]);
        if (rng() < 0.03) { u += 0.12; continue; } // a gap where something sold
        const along = (alongX ? x0 : z0) + u + ww / 2;
        const across = sides === 0 ? (a0 + a1) / 2 + f * (0.03 + dd / 2) : back + f * (0.025 + dd / 2);
        const lean = rng() < 0.04 ? (rng() - 0.5) * 0.4 : 0;
        const px = alongX ? along : across, pz = alongX ? across : along;
        const sx = alongX ? ww : dd, sz = alongX ? dd : ww;
        _e.set(alongX ? 0 : lean, 0, alongX ? lean : 0);
        _m.compose(_p.set(px, y + 0.022 + hh / 2, pz), _q.setFromEuler(_e), _s.set(sx, hh, sz));
        im.setMatrixAt(k, _m);
        im.setColorAt(k, _c.set(palette[Math.floor(rng() * palette.length)]).offsetHSL(0, (rng() - 0.5) * 0.1, (rng() - 0.5) * 0.12));
        B.products.push({ im, i: k++, x: px, y: y + 0.022 + hh / 2, z: pz, w: sx, h: hh, d: sz, color: _c.getHex(), name, fragile });
        u += ww + 0.002;
      }
    }
  }
  im.count = k;
  im.castShadow = true;
  im.receiveShadow = true;
  B.group.add(im);
  return im;
}

// Books lying flat in stacks on a table top (y), facing out.
function bookStacks(B, x0, z0, x1, z1, y, seed, palette = BOOK_COLORS) {
  const rng = makeRng(seed), items = [];
  for (let x = x0 + 0.2; x < x1 - 0.15; x += 0.3) {
    for (let z = z0 + 0.2; z < z1 - 0.15; z += 0.32) {
      const col = palette[Math.floor(rng() * palette.length)];
      const nb = 1 + Math.floor(rng() * 5);
      for (let j = 0; j < nb; j++) items.push({ x: x + (rng() - 0.5) * 0.02, y: y + 0.015 + j * 0.03, z: z + (rng() - 0.5) * 0.02, ry: (rng() - 0.5) * 0.1, sx: 0.22, sy: 0.028, sz: 0.3, c: col });
    }
  }
  inst(B, UNIT, items, { rough: 0.7 });
}

// A small yellow card on a table: the bookseller's pick.
function shelfTalker(B, x, y, z, rot, text) {
  const t = canvasTex(192, 128, (c, w, h) => {
    c.fillStyle = '#ffe082'; c.fillRect(0, 0, w, h);
    c.fillStyle = BLK; c.fillRect(0, 0, w, 26);
    c.fillStyle = YEL; c.font = 'bold 15px Helvetica'; c.fillText('COUP DE CŒUR', 10, 18);
    c.fillStyle = '#222'; c.font = 'italic 15px Georgia';
    const words = text.split(' ');
    let line = '', yy = 48;
    for (const wd of words) { if (c.measureText(line + wd).width > w - 16) { c.fillText(line, 8, yy); line = ''; yy += 18; } line += wd + ' '; }
    c.fillText(line, 8, yy);
  });
  const m = B.plane(x, y, z, 0.22, 0.15, rot, new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide }));
  m.rotation.x = -0.25;
  return m;
}

// A display table: low, black, with a yellow edge.
function displayTable(B, x0, z0, x1, z1, y = 0.72) {
  B.box(x0 + 0.08, z0 + 0.08, x1 - 0.08, z1 - 0.08, 0, y - 0.04, B.mat(0x1f1f1f, { roughness: 0.6 }), 'obst');
  B.box(x0, z0, x1, z1, y - 0.04, y, B.mat(0x2a2a2a, { roughness: 0.4 }));
  B.box(x0 - 0.01, z0 - 0.01, x1 + 0.01, z1 + 0.01, y - 0.07, y - 0.035, B.mat(0xe1a925, { roughness: 0.5 }), null, false);
}

// Phones (or tablets) on little security stands, screens lit.
function phoneStands(B, pts, y, kind = 'phone') {
  const body = [], scr = [], stand = [];
  const [w, h] = kind === 'tablet' ? [0.17, 0.24] : kind === 'watch' ? [0.04, 0.05] : [0.075, 0.155];
  pts.forEach(([x, z, rot], i) => {
    stand.push({ x, y: y + 0.04, z, sx: 0.05, sy: 0.08, sz: 0.05, c: 0xdddddd });
    body.push({ x, y: y + 0.09 + h / 2, z, rx: -0.35, ry: rot, sx: w, sy: h, sz: 0.008, c: [0x1a1a1a, 0xe0e0e0, 0x37474f, 0xb0bec5, 0x9575cd][i % 5] });
    const fx = Math.sin(rot) * 0.006, fz = Math.cos(rot) * 0.006;
    scr.push({ x: x + fx, y: y + 0.09 + h / 2 + 0.002, z: z + fz, rx: -0.35, ry: rot, sx: w * 0.9, sy: h * 0.92, sz: 0.002, c: [0x4fc3f7, 0xf06292, 0x81c784, 0xffb74d, 0xba68c8][i % 5] });
  });
  inst(B, UNIT, stand, { metal: 0.6, rough: 0.3 });
  inst(B, UNIT, body, { metal: 0.4, rough: 0.25 });
  inst(B, UNIT, scr, { mat: new THREE.MeshBasicMaterial({ color: 0xffffff }) });
}

// Headphones hung on a wall grid (face: +1 towards +x, -1 towards -x).
function headphoneWall(B, x, z0, z1, face, rows = 4) {
  const band = [], cups = [];
  const rng = makeRng(77);
  for (let r = 0; r < rows; r++) {
    for (let z = z0 + 0.4; z < z1 - 0.3; z += 0.55) {
      const y = 0.95 + r * 0.45, col = [0x111111, 0xf5f5f5, 0x263238, 0xc62828, 0x1565c0, 0xd7ccc8][Math.floor(rng() * 6)];
      band.push({ x: x + face * 0.12, y: y + 0.09, z, sx: 0.03, sy: 0.03, sz: 0.2, c: col });
      for (const s of [-1, 1]) cups.push({ x: x + face * 0.12, y, z: z + s * 0.1, rx: Math.PI / 2, sx: 0.09, sy: 0.04, sz: 0.11, c: col });
    }
  }
  inst(B, UNIT, band, { rough: 0.4 });
  inst(B, new THREE.CylinderGeometry(0.5, 0.5, 1, 14), cups, { rough: 0.45 });
}

// An escalator rising towards +z from the floor at z0 up through the ceiling
// at z0 + len. With `drop` = H it is the same escalator seen from the floor
// above (only its top end sticks out of the well). Returns the steps texture.
function escalator(B, x, z0, len, opts = {}) {
  const { w = 1.0, drop = 0 } = opts;
  const H = B.H, a = Math.atan2(H, len), L = Math.hypot(H, len);
  const ca = Math.cos(a), sa = Math.sin(a);
  const steel = B.mat(0xc3c8cc, { metalness: 0.85, roughness: 0.28 });
  const rail = B.mat(0x0f0f0f, { roughness: 0.35 });
  const glassM = glass(0.16);
  const along = (sx, sy, mat, xo, n, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, L), mat);
    m.rotation.x = -a;
    m.position.set(x + xo, H / 2 - drop + n * ca, z0 + len / 2 - n * sa);
    m.castShadow = cast; m.receiveShadow = true;
    B.group.add(m);
    return m;
  };
  along(w + 0.36, 0.9, steel, 0, -0.46);
  const t = stepsTex();
  t.repeat.set(1, L / 0.4);
  const steps = new THREE.Mesh(new THREE.PlaneGeometry(w, L), new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.35 }));
  steps.rotation.x = -Math.PI / 2 - a;
  steps.position.set(x, H / 2 - drop + 0.012 * ca, z0 + len / 2 - 0.012 * sa);
  steps.receiveShadow = true;
  B.group.add(steps);
  const end = drop ? z0 + len : z0, yEnd = drop ? 0 : 0, out = drop ? 1 : -1;
  for (const s of [-1, 1]) {
    const xo = s * (w / 2 + 0.08);
    along(0.05, 0.24, steel, s * (w / 2 + 0.03), 0.1);
    along(0.02, 0.86, glassM, xo, 0.6, false);
    along(0.09, 0.07, rail, xo, 1.06);
    // The flat end on the floor: glass, the handrail running on and
    // turning round under itself.
    const hy = yEnd + 1.06 * ca, hz = end - 1.06 * sa;
    const zA = Math.min(hz, end + out * 1.3), zB = Math.max(hz, end + out * 1.3);
    B.box(x + xo - 0.045, zA, x + xo + 0.045, zB, hy - 0.035, hy + 0.035, rail, null, false);
    B.box(x + xo - 0.01, Math.min(end, end + out * 1.3), x + xo + 0.01, Math.max(end, end + out * 1.3), yEnd + 0.12, hy - 0.06, glassM, null, false);
    const newel = new THREE.Mesh(new THREE.TorusGeometry((hy - 0.1) / 2, 0.035, 6, 14, Math.PI), rail);
    newel.rotation.set(0, out > 0 ? -Math.PI / 2 : Math.PI / 2, -Math.PI / 2);
    newel.position.set(x + xo, (hy + 0.1) / 2, end + out * 1.3);
    B.group.add(newel);
  }
  // Comb plate and landing.
  B.box(x - w / 2 - 0.15, Math.min(end, end + out * 1.4), x + w / 2 + 0.15, Math.max(end, end + out * 1.4), 0, 0.025, steel, null, false);
  B.box(x - w / 2, Math.min(end, end + out * 0.06), x + w / 2, Math.max(end, end + out * 0.06), 0.025, 0.04, B.mat(0xf2c200), null, false);
  return t;
}

// The opening in the ceiling where the escalators go up.
function ceilingWell(B, x0, x1, z0, z1) {
  const H = B.H;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), new THREE.MeshBasicMaterial({ map: wellUpTex() }));
  m.rotation.x = Math.PI / 2;
  m.position.set((x0 + x1) / 2, H - 0.02, (z0 + z1) / 2);
  B.group.add(m);
  const white = B.mat(0xf2f2f2, { roughness: 0.8 });
  B.box(x0 - 0.12, z0 - 0.12, x1 + 0.12, z0, H - 0.5, H, white, null, false);
  B.box(x0 - 0.12, z0, x0, z1, H - 0.5, H, white, null, false);
  B.box(x1, z0, x1 + 0.12, z1, H - 0.5, H, white, null, false);
}

// The opening in the floor where the escalators come up, with its glass
// balustrade. The landing is on the +z side.
function floorWell(B, x0, x1, z0, z1) {
  hplane(B, (x0 + x1) / 2, 0.02, (z0 + z1) / 2, x1 - x0, z1 - z0, new THREE.MeshBasicMaterial({ map: wellDownTex() }));
  const steel = B.mat(0xc3c8cc, { metalness: 0.85, roughness: 0.28 }), g = glass(0.18);
  const rail = (ax, az, bx, bz) => {
    B.box(Math.min(ax, bx) - 0.03, Math.min(az, bz) - 0.03, Math.max(ax, bx) + 0.03, Math.max(az, bz) + 0.03, 1.0, 1.06, steel, null, false);
    B.box(Math.min(ax, bx) - 0.01, Math.min(az, bz) - 0.01, Math.max(ax, bx) + 0.01, Math.max(az, bz) + 0.01, 0.04, 1.0, g, null, false);
  };
  rail(x0 - 0.05, z0, x0 - 0.05, z1 - 1.2);
  rail(x1 + 0.05, z0, x1 + 0.05, z1 - 1.2);
  rail(x0 - 0.05, z0 - 0.05, x1 + 0.05, z0 - 0.05);
  B.box(x0 - 0.1, z0 - 0.1, x1 + 0.1, z0, -0.3, 0.02, B.mat(0xf2f2f2), null, false);
  B.solid(Math.floor(x0 - 0.1), Math.floor(z0 - 0.1), Math.ceil(x1 + 0.1), Math.ceil(z1 - 0.2), 'obst');
}

// Lift doors in a wall facing `face` (+1: the doors look towards +z).
function liftDoors(B, x, zw, face, floorLabel) {
  const steel = B.mat(0xb9bec2, { metalness: 0.9, roughness: 0.22 }), dark = B.mat(0x2a2a2a);
  const z = zw + face * 0.02;
  B.box(x - 0.85, Math.min(z, z + face * 0.08), x + 0.85, Math.max(z, z + face * 0.08), 0, 2.45, dark, null, false);
  for (const s of [-1, 1]) {
    const xa = s < 0 ? x - 0.6 : x + 0.005, xb = s < 0 ? x - 0.005 : x + 0.6;
    B.box(xa, Math.min(z, z + face * 0.1), xb, Math.max(z, z + face * 0.1), 0.02, 2.2, steel, null, false);
  }
  B.box(x - 0.004, Math.min(z, z + face * 0.11), x + 0.004, Math.max(z, z + face * 0.11), 0.02, 2.2, dark, null, false);
  // Floor indicator above, call buttons beside.
  const ind = canvasTex(128, 48, (c, w, h) => { c.fillStyle = '#050505'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff9f1a'; c.font = 'bold 30px monospace'; c.textAlign = 'center'; c.fillText(floorLabel, w / 2, 35); });
  B.plane(x, 2.62, z + face * 0.1, 0.36, 0.14, face > 0 ? 0 : Math.PI, glowMat(ind, 0.9));
  B.box(x + 0.95, Math.min(z, z + face * 0.03), x + 1.1, Math.max(z, z + face * 0.03), 1.0, 1.3, steel, null, false);
  B.plane(x + 1.025, 1.2, z + face * 0.035, 0.05, 0.05, face > 0 ? 0 : Math.PI, new THREE.MeshBasicMaterial({ color: 0x8fd3ff }));
  B.plane(x + 1.025, 1.1, z + face * 0.035, 0.05, 0.05, face > 0 ? 0 : Math.PI, new THREE.MeshBasicMaterial({ color: 0xdfe6ea }));
}

// Glass queue posts with retractable belts.
function queuePosts(B, pts) {
  const post = B.mat(0xb0b6ba, { metalness: 0.9, roughness: 0.25 }), belt = B.mat(0x1a1a1a, { roughness: 0.6 });
  pts.forEach(([x, z], i) => {
    B.cyl(x, z, 0.03, 0, 0.95, post, null, 10);
    B.cyl(x, z, 0.16, 0, 0.03, post, null, 16);
    const n = pts[i + 1];
    if (n && Math.hypot(n[0] - x, n[1] - z) < 2.6) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.05, Math.hypot(n[0] - x, n[1] - z)), belt);
      m.position.set((x + n[0]) / 2, 0.9, (z + n[1]) / 2);
      m.rotation.y = Math.atan2(n[0] - x, n[1] - z);
      B.group.add(m);
    }
  });
}

// A reading armchair (fixed): sit with E to read for a while.
function armchair(B, x, z, heading, color = 0x8d3b2f) {
  const m = B.mat(color, { roughness: 0.85 }), legs = B.mat(0x3e2723);
  const g = new THREE.Group();
  const add = (w, h, d, px, py, pz, mat = m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(px, py, pz); b.castShadow = b.receiveShadow = true; g.add(b); };
  add(0.8, 0.2, 0.75, 0, 0.32, 0.02);
  add(0.8, 0.62, 0.16, 0, 0.62, -0.34);
  for (const s of [-1, 1]) add(0.13, 0.3, 0.7, s * 0.4, 0.55, 0);
  for (const [dx, dz] of [[-0.33, -0.3], [0.33, -0.3], [-0.33, 0.3], [0.33, 0.3]]) add(0.05, 0.22, 0.05, dx, 0.11, dz, legs);
  g.position.set(x, 0, z);
  g.rotation.y = heading;
  B.group.add(g);
  B.solid(Math.floor(x - 0.3), Math.floor(z - 0.3), Math.floor(x - 0.3) + 1, Math.floor(z - 0.3) + 1, 'obst');
  B.statics.push({ x0: x - 0.45, z0: z - 0.45, x1: x + 0.45, z1: z + 0.45, y0: 0, y1: 0.95 });
}

// Customers riding the escalators (moved by the floor's update).
function riders(B, list) {
  for (const r of list) B.npc('rider', r.x, r.z0 + r.t, r.up ? 0 : Math.PI, { y: 0.01, data: { ride: r }, anim: 'idle', outfit: undefined });
}

function updateRiders(s, dt) {
  const B = s.current.B;
  for (const n of s.npcs) {
    const r = n.data && n.data.ride;
    if (!r || n.ped.dead || n.state !== 'post') continue;
    r.t = (r.t + dt * 0.55) % r.len;
    const along = r.up ? r.t : r.len - r.t;
    const p = n.ped;
    p.x = n.home.x = B.ox + r.x;
    p.z = n.home.z = B.oz + r.z0 + along;
    p.heading = n.home.heading = r.up ? 0 : Math.PI;
    p.speed = 0;
    n.y = Math.max(0.001, (along / r.len) * B.H - 0.02);
  }
}

// Riding an escalator: on the steps, up into the ceiling (or down into the
// floor), then the fade and the next floor.
function rideEscalator(s, o) {
  const g = s.game, B = s.current.B, pl = g.player;
  const tanA = B.H / 8, st = { faded: false, done: false };
  const arrive = () => {
    if (st.done) return;
    st.done = true;
    s.cancelAction();
    pl.x = B.ox + o.to.x; pl.z = B.oz + o.to.z; pl.y = 0; pl.vx = pl.vz = 0;
    pl.heading = o.to.h; g.cam.yaw = o.to.h + Math.PI;
    g.hud.toast(o.arrive);
  };
  s.doAction(o.label, 3.4, () => { if (!st.faded) { st.faded = true; g.hud.fade(0.6, arrive); } }, {
    anim: 'idle', heading: o.up ? 0 : Math.PI,
    sound: () => g.audio.noiseBurst(3.2, 220, 0.05, 0.4),
    tick: (dt, k) => {
      if (st.done) return;
      const z = o.z + (o.up ? 1 : -1) * k * 4.8;
      pl.x = B.ox + o.x; pl.z = B.oz + z;
      const y = o.up ? Math.max(0, z - o.edge) * tanA : -Math.max(0, o.edge - z) * tanA;
      pl.busyY = y; pl.y = Math.max(0, y);
      if (k > 0.82 && !st.faded) { st.faded = true; g.hud.fade(0.7, arrive); }
    },
  });
}

// The lift: pick a floor.
function liftMenu(s, here) {
  const g = s.game;
  g.hud.shop('Ascenseur', `Vous êtes au ${FLOORS[here].name.toLowerCase()}. Où allez-vous ?`, FLOORS.map((f, i) => ({
    label: `${f.name} — ${f.what}`, price: 0,
    action: () => {
      g.hud.closeShop();
      if (i === here) { g.hud.toast('Les portes se referment… et se rouvrent. Vous êtes déjà à cet étage.'); return true; }
      const B = s.current.B, pl = g.player;
      g.audio.chime();
      s.doAction(i > here ? 'L’ascenseur monte…' : 'L’ascenseur descend…', 2.2, () => {
        g.hud.fade(0.7, () => {
          pl.x = B.ox + f.lift.x; pl.z = B.oz + f.lift.z; pl.y = 0; pl.heading = f.lift.h; g.cam.yaw = f.lift.h + Math.PI;
          g.audio.chime();
          g.hud.toast(`Ding ! ${f.name} : ${f.what}.`);
        });
      }, { anim: 'idle' });
      return true;
    },
  })));
}

const FLOORS = [
  { name: 'Rez-de-chaussée', what: 'accueil, billetterie, café, téléphonie, son, photo, caisses', lift: { x: -4, z: 24.9, h: Math.PI } },
  { name: '1er étage', what: 'livres, BD, mangas, Fnac Kids, papeterie, rencontres', lift: { x: -4, z: 28.1, h: 0 } },
  { name: '2e étage', what: 'vinyles, CD, DVD, jeux vidéo, informatique, TV, SAV', lift: { x: -4, z: 54.1, h: 0 } },
];

// ---- Things to read, play and listen to -----------------------------------
const EXCERPTS = [
  '« Longtemps, je me suis couché de bonne heure… » Vous refermez : trop long.',
  '« Il était une fois, à Lyon, une praline qui voulait devenir rose. » Joli début.',
  'Un polar : le coupable est le traboulier. Vous avez lu la fin en premier, comme d’habitude.',
  'Un roman de SF : en 2350, Fourvière est une base spatiale. Pourquoi pas.',
  'Un recueil de recettes de quenelles. Page 42 tachée de sauce Nantua.',
  'Le guide « Lyon secret » : 12 traboules, 3 bouchons, 0 pralines. Décevant.',
  'Une biographie de Guignol, préfacée par Gnafron. Très partiale.',
];
const BD_LINES = [
  'Une BD de cape et d’épée chez les canuts. Les dessins sont superbes.',
  'Un tome 37 d’une série que vous n’avez jamais lue. Vous êtes perdu.',
  'Une BD jeunesse : un pigeon de Bellecour devient détective. Génial.',
  'Un roman graphique en noir et blanc sur la Croix-Rousse. Vous êtes ému.',
];
const FILMS = [
  'DVD « Les Pralines de la colère » : un drame rural en trois heures.',
  'Blu-ray « Traboule 2 : le retour » : plus de traboules, moins de scénario.',
  'Coffret « Intégrale Guignol » : 14 disques, dont 3 de coups de bâton.',
  'Film « La Fête des Lumières » : un thriller qui se passe le 8 décembre.',
];
const VINYLS = [
  ['Les Gones Électriques', 'Fourvière Disco', 1978],
  ['Mademoiselle Quenelle', 'Sauce Nantua Blues', 1964],
  ['Saône & Rhône', 'Confluences', 1991],
  ['DJ Canut', 'Métier à tisser (Remix)', 2009],
  ['Les Traboulards', 'Escaliers et Courettes', 1983],
  ['Orchestre de la Ficelle', 'Pentes de la Croix-Rousse', 1972],
  ['Pralinator', 'Rose Bonbon Metal', 2016],
];

function arcadeTex(name, hue) {
  return canvasTex(256, 192, (c, w, h) => {
    c.fillStyle = '#05051a'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 40; k++) { c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillRect((k * 53) % w, (k * 37) % h, 2, 2); }
    c.fillStyle = `hsl(${hue},90%,60%)`;
    for (let r = 0; r < 3; r++) for (let k = 0; k < 7; k++) { const x = 24 + k * 30, y = 30 + r * 22; c.fillRect(x, y, 16, 10); c.fillRect(x + 4, y + 10, 8, 4); }
    c.fillStyle = '#e0559a'; c.fillRect(w / 2 - 12, h - 30, 24, 12); c.fillRect(w / 2 - 3, h - 38, 6, 8);
    c.fillStyle = '#fff'; c.font = 'bold 14px monospace'; c.fillText(name, 8, 16); c.fillText('HI 042000', w - 96, 16);
  });
}

function gameScreen(title, kind) {
  return (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, 0, h);
    if (kind === 'kart') { gr.addColorStop(0, '#5ec8ff'); gr.addColorStop(0.5, '#b8ecff'); gr.addColorStop(0.5, '#5a8f3c'); gr.addColorStop(1, '#3f6b29'); }
    else if (kind === 'rpg') { gr.addColorStop(0, '#2b1055'); gr.addColorStop(1, '#7597de'); }
    else { gr.addColorStop(0, '#ff6f00'); gr.addColorStop(1, '#3e0d0d'); }
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    if (kind === 'kart') {
      ctx.fillStyle = '#555'; ctx.beginPath(); ctx.moveTo(w * 0.2, h); ctx.lineTo(w * 0.46, h * 0.5); ctx.lineTo(w * 0.54, h * 0.5); ctx.lineTo(w * 0.8, h); ctx.fill();
      ctx.fillStyle = '#e0559a'; ctx.fillRect(w * 0.44, h * 0.78, w * 0.12, h * 0.1);
      ctx.fillStyle = '#fff'; ctx.fillRect(w * 0.49, h * 0.55, 4, h * 0.08);
    } else if (kind === 'rpg') {
      ctx.fillStyle = '#ffe082'; ctx.beginPath(); ctx.arc(w * 0.75, h * 0.3, h * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1b1b3a'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(w * 0.3, h * 0.45); ctx.lineTo(w * 0.55, h); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(10, h * 0.72, w - 20, h * 0.22);
      ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText('Gnafron : « Tu veux une quenelle ? »', 18, h * 0.85);
    } else {
      ctx.fillStyle = '#ffd54f'; ctx.fillRect(w * 0.25, h * 0.4, w * 0.1, h * 0.45);
      ctx.fillStyle = '#7e57c2'; ctx.fillRect(w * 0.62, h * 0.4, w * 0.1, h * 0.45);
      ctx.fillStyle = '#fff'; ctx.fillRect(10, 10, w * 0.4, 8); ctx.fillRect(w * 0.55, 10, w * 0.4, 8);
      ctx.fillStyle = '#ffeb3b'; ctx.font = 'bold 22px sans-serif'; ctx.fillText('K.O.', w * 0.42, h * 0.3);
    }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif'; ctx.fillText(title, 8, h - 8);
  };
}

// The TV wall: one moving picture on every screen.
const TV_SCENES = ['Documentaire : les Alpes', 'Match : OL – PSG', 'Démo 8K : les poissons', 'Clip : Les Gones Électriques'];
function drawTvWall(c, t, ch) {
  const w = c.width, h = c.height, ctx = c.getContext('2d');
  if (ch === 0) {
    const gr = ctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#87b8e8'); gr.addColorStop(1, '#f3e3c3');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#5a6b7d';
    ctx.beginPath(); ctx.moveTo(0, h * 0.75);
    for (let x = 0; x <= w; x += 16) ctx.lineTo(x, h * (0.45 + 0.2 * Math.abs(Math.sin(x * 0.02 + t * 0.15))));
    ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(w * 0.3, h * 0.47); ctx.lineTo(w * 0.36, h * 0.38); ctx.lineTo(w * 0.42, h * 0.47); ctx.fill();
    ctx.fillStyle = '#2f4f2f'; ctx.fillRect(0, h * 0.86, w, h * 0.14);
  } else if (ch === 1) {
    ctx.fillStyle = '#2e7d32'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.beginPath(); ctx.moveTo(w / 2, 8); ctx.lineTo(w / 2, h - 8); ctx.stroke(); ctx.beginPath(); ctx.arc(w / 2, h / 2, h * 0.18, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 10; k++) {
      const x = w / 2 + Math.sin(t * 0.7 + k * 1.7) * w * 0.38, y = h / 2 + Math.cos(t * 0.5 + k * 2.3) * h * 0.35;
      ctx.fillStyle = k < 5 ? '#fff' : '#0d47a1'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(w / 2 + Math.sin(t * 1.3) * w * 0.3, h / 2 + Math.sin(t * 0.9) * h * 0.3, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(8, 8, 96, 16); ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.fillText('OL 1 - 0 PSG  62\'', 12, 20);
  } else if (ch === 2) {
    const gr = ctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0277bd'); gr.addColorStop(1, '#002f4b');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 9; k++) {
      const x = ((k * 61 + t * (20 + k * 6)) % (w + 60)) - 30, y = 20 + (k * 37) % (h - 40) + Math.sin(t * 2 + k) * 6;
      ctx.fillStyle = ['#ff8f00', '#ffeb3b', '#e91e63', '#00e5ff'][k % 4];
      ctx.beginPath(); ctx.ellipse(x, y, 14, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - 12, y); ctx.lineTo(x - 22, y - 7); ctx.lineTo(x - 22, y + 7); ctx.fill();
    }
  } else {
    for (let k = 0; k < 8; k++) { ctx.fillStyle = `hsl(${(t * 60 + k * 45) % 360},80%,${40 + 10 * Math.sin(t * 3 + k)}%)`; ctx.fillRect((k * w) / 8, 0, w / 8 + 1, h); }
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.arc(w / 2, h * 0.62, h * 0.22, Math.PI, 0); ctx.fill();
    ctx.fillRect(w / 2 - h * 0.06, h * 0.25, h * 0.12, h * 0.2);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, h - 16, w, 16);
  ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.fillText(TV_SCENES[ch], 6, h - 4);
}

// ============================================================================
export { FLOORS, rideEscalator, liftMenu, escalator, ceilingWell, floorWell, liftDoors, queuePosts, armchair, riders, updateRiders, displayTable, bookStacks, shelfTalker, phoneStands, headphoneWall, wallText, spinesTex, lockersTex, comicTex, kidsCarpetTex, sheetTex, muralTex, arcadeTex, gameScreen, drawTvWall, TV_SCENES, EXCERPTS, BD_LINES, FILMS, VINYLS, MANGA, KIDS, GAMES, PAPER, UNIT };

// ============================================================================
// ---- The store ----------------------------------------------------------------
const CAFE_MENU = [
  { label: 'Café latte', price: 4, stamina: true, drink: true, msg: 'Un latte bien mousseux. Vous voilà d’attaque.' },
  { label: 'Iced latte vanille', price: 5, stamina: true, drink: true, heal: 4 },
  { label: 'Muffin myrtilles', price: 3, heal: 10 },
  { label: 'Cookie tout chocolat', price: 3, heal: 8 },
  { label: 'Bagel saumon', price: 8, heal: 25 },
  { label: 'Buddha bowl (le midi)', price: 11, heal: 40, msg: 'Un buddha bowl plein de graines. Vous vous sentez en pleine santé (+40).' },
];
const TICKETS = [
  { label: 'Concert à la Halle Tony Garnier', price: 49, msg: 'Billet imprimé : fosse debout, samedi 20 h.' },
  { label: 'OL – Saint-Étienne au Groupama Stadium', price: 35, msg: 'Billet de derby ! Virage nord, ambiance garantie.' },
  { label: 'Les Nuits de Fourvière (théâtre antique)', price: 42, msg: 'Gradins de pierre : prévoyez un coussin.' },
  { label: 'Guignol au théâtre du Vieux Lyon', price: 12, msg: 'Le spectacle préféré de Gnafron. Il y va tous les dimanches.' },
  { label: 'Carte adhérent Fnac (1 an)', price: 15, msg: 'Carte adhérent : 5 % sur les livres. Le vendeur est ravi.', card: true },
];
const PHONES = [
  { x: -10.5, z: 12.6, name: 'Smartphone « Gone Pro Max »', price: 1199, desc: 'Trois caméras, un écran qui se plie, une batterie qui tient (presque) la journée.' },
  { x: -10.5, z: 16.1, name: 'Smartphone pliant « Traboule Fold »', price: 1499, desc: 'Il se plie en deux, comme les traboules.' },
  { x: -7, z: 12.6, name: 'Montre connectée sport', price: 299, desc: 'Compte vos pas, vos pralines et vos battements de cœur.' },
  { x: -7, z: 16.1, name: 'Tablette 11 pouces', price: 649, desc: 'Parfaite pour lire des BD dans le métro.' },
];
const AUDIO = [
  { x: 9, z: 11.6, name: 'Enceinte Bluetooth étanche', price: 149, desc: 'Résiste à la pluie lyonnaise et aux pique-niques au parc de la Tête d’Or.' },
  { x: 9, z: 15.1, name: 'Appareil photo hybride', price: 899, desc: 'Avec un objectif 24-70. Fourvière n’aura jamais été aussi nette.' },
];
const PICKS = [
  { name: 'Prix Goncourt de l’année', price: 22, desc: 'Le roman dont tout le monde parle et que personne n’a fini.' },
  { name: 'Polar « Meurtre à la Croix-Rousse »', price: 21, desc: 'Coup de cœur de Sophie, libraire.' },
  { name: 'Roman « Les Pralines de Bellecour »', price: 19, desc: 'Une saga familiale sur trois générations de confiseurs.' },
  { name: 'BD « Le Pigeon de Bellecour », tome 1', price: 15, desc: 'Un pigeon détective. Les enfants adorent.' },
  { name: 'Manga « Gone no Ken », tome 12', price: 7, desc: 'Le tome 12 vient de sortir. Le 13 aussi, au Japon.' },
];

export const FNAC = {
  id: 'fnac', brand: 'fnac', size: [28, 78], height: 4.6, gates: true,
  street: { x: -67.0, z: 480.0, nx: -0.939, nz: -0.345, width: 14, logo: 2.4 }, // 85 rue de la République
  productName: 'un livre',
  welcome: 'Fnac Bellecour : trois étages, escalators au centre. Attention aux portiques antivol à la sortie.',
  posters: [['Rentrée littéraire', 'Nos coups de cœur'], ['Son & Image', '-20 % sur les casques'], ['Jeux vidéo', 'Précommandez'], ['Billetterie', 'Concerts à Lyon']],
  build(B, sys) {
    const { H } = B;
    B.shell({ floor: tileTexture('#3b3b3b', '#353535', 6, 'rgba(0,0,0,0.3)'), floorTile: 6, floorRough: 0.45, wall: 0xf5f5f5, frame: 0x1a1a1a, ceiling: 0x2e2e2e });
    const yellow = B.mat(0xe1a925, { roughness: 0.5 }), black = B.mat(0x1a1a1a, { roughness: 0.6 }), white = B.mat(0xf4f4f4, { roughness: 0.7 });
    const steel = B.mat(0xb7bcc0, { metalness: 0.8, roughness: 0.3 });
    const wallM = B.mat(0xf5f5f5, { roughness: 0.85 });
    // Floors between the levels (full-height walls; the escalators and the
    // lift are the only ways up).
    B.wallX(26, -14, 14, wallM);
    B.wallX(52, -14, 14, wallM);
    B.fx = { esc: [], tv: null, tvT: 0, ch: 0 };
    const esc = (x, z0, opts, dir) => { const t = escalator(B, x, z0, 8, opts); B.fx.esc.push({ t, dir }); };

    // ======================= GROUND FLOOR =====================================
    B.zone('rdc', -1, 26.5, { entry: { x: 0.7, z: 12.6 } }, () => {
      // Anti-theft gates.
      for (const x of [-4, -1.6, 1.6, 4]) {
        B.box(x - 0.08, 1.6, x + 0.08, 2.3, 0, 1.55, B.mat(0xdcdcdc, { metalness: 0.6, roughness: 0.3 }));
        B.box(x - 0.05, 1.62, x + 0.05, 2.28, 1.55, 1.62, B.mat(0xff4040, { emissive: 0xff2020, emissiveIntensity: 0.8 }));
      }
      // The store plan by the door.
      B.box(5.2, 3.0, 6.0, 3.2, 0, 2.2, black, 'obst');
      B.plane(5.6, 1.35, 2.98, 0.72, 1.5, Math.PI, new THREE.MeshStandardMaterial({ map: textBoard(['2e  Vinyles · CD · DVD', '     Jeux vidéo · VR · TV', '     Informatique · SAV', '1er Livres · BD · Mangas', '     Fnac Kids · Papeterie', '     Rencontres-dédicaces', 'RDC Café · Billetterie', '     Téléphonie · Son · Photo', '     Retrait · Caisses'], { w: 256, h: 512, bg: '#1a1a1a', fg: '#f5f5f5', title: 'PLAN', titleColor: YEL, font: 18 }), emissive: 0xffffff, emissiveIntensity: 0.25 }));
      B.act({ x: 5.6, z: 2.4, r: 0.9, label: 'Lire le plan du magasin', act: (s) => s.game.hud.toast('RDC : café, billetterie, téléphonie, son, retrait, caisses. 1er : livres, BD, mangas, Kids, papeterie. 2e : vinyles, jeux vidéo, informatique, SAV.') });
      // --- Columbus Café (by the exit, on the left).
      const wood = new THREE.MeshStandardMaterial({ map: (() => { const t = woodTexture('#6d4c35'); t.repeat.set(2, 1); return t; })(), roughness: 0.6 });
      B.box(-14, 1.5, -13.3, 8.5, 0, 0.92, wood, 'obst');
      B.box(-14, 1.45, -13.25, 8.55, 0.92, 0.96, B.mat(0x2b2b2b, { roughness: 0.3 }));
      // Espresso machine, grinder, cups.
      B.box(-13.95, 3.2, -13.4, 4.6, 0.96, 1.42, steel);
      for (const z of [3.5, 3.9, 4.3]) B.cyl(-13.32, z, 0.03, 1.08, 1.16, B.mat(0x222222), null, 8);
      B.box(-13.9, 5.2, -13.5, 5.6, 0.96, 1.36, B.mat(0x222222));
      B.cyl(-13.7, 5.4, 0.1, 1.36, 1.5, B.mat(0x5d4037, { transparent: true, opacity: 0.7 }), null, 12);
      inst(B, new THREE.CylinderGeometry(0.045, 0.035, 0.1, 12), Array.from({ length: 12 }, (_, i) => ({ x: -13.7 + (i % 3) * 0.1, y: 1.01 + Math.floor(i / 9) * 0.1, z: 6.6 + Math.floor(i / 3) % 3 * 0.11, c: 0xf5f5f5 })));
      const board = canvasTex(512, 256, (c, w, h) => {
        c.fillStyle = '#3e2c23'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#f2e6d0'; c.font = 'bold 30px Georgia, serif'; c.fillText('Columbus Café & Co', 20, 40);
        c.font = '20px Georgia, serif';
        CAFE_MENU.forEach((m, i) => { c.fillText(m.label, 24, 80 + i * 28); c.fillText(formatMoney(m.price), 400, 80 + i * 28); });
      });
      B.plane(-13.98, 2.5, 5, 3.4, 1.7, Math.PI / 2, glowMat(board, 0.35));
      // Counter with the pastry display.
      B.box(-11.6, 1.5, -10.8, 7.5, 0, 1.0, wood, 'obst');
      B.box(-11.65, 1.45, -10.75, 7.55, 1.0, 1.04, B.mat(0x2b2b2b, { roughness: 0.3 }));
      B.box(-11.55, 4.0, -10.85, 7.3, 1.04, 1.4, glass(0.22));
      const pastries = [];
      for (let k = 0; k < 18; k++) pastries.push({ x: -11.2 + (k % 2) * 0.22 - 0.1, y: 1.1, z: 4.2 + Math.floor(k / 2) * 0.34, sx: 1, sy: 1, sz: 1, c: [0x8d5a2b, 0x5d3a1a, 0xd9a35b, 0xc77d3b][k % 4] });
      inst(B, new THREE.CylinderGeometry(0.07, 0.055, 0.09, 12), pastries, { rough: 0.8 });
      const cafeTill = B.till({ x: -10.2, z: 3.0, cash: [150, 380] });
      B.box(-11.5, 2.8, -11.1, 3.2, 1.04, 1.2, B.mat(0x222222));
      B.npc('cashier', -12.4, 3.0, Math.PI / 2, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x3e2723, bottom: 0x1a1a1a, hat: 0x3e2723 }, till: cafeTill, name: 'Léa, la barista' });
      B.act({ x: -10.1, z: 5.2, r: 1.1, label: 'Commander au Columbus Café', act: (s) => menu(s, 'Columbus Café & Co', 'Le café de la Fnac, côté sortie. À emporter ou sur place.', CAFE_MENU, 'Léa') });
      // Tables, a low planter between the café and the store.
      for (const z of [2.2, 5.2, 8.0]) dining(B, -8.8, z, 0xe8e2d6, 0x3e2723);
      coffeeCup(B, -8.5, 2.5); coffeeCup(B, -8.15, 5.6);
      B.box(-7.2, 4.2, -6.9, 9.6, 0, 0.7, wood, 'obst');
      inst(B, new THREE.IcosahedronGeometry(0.22, 0), Array.from({ length: 12 }, (_, i) => ({ x: -7.05, y: 0.82, z: 4.4 + i * 0.45, sx: 1, sy: 0.8 + (i % 3) * 0.2, sz: 1, ry: i, c: 0x4e7d2f })), { rough: 0.9 });
      hangSign(B, -10, 5, 'COLUMBUS CAFÉ & CO', { rot: Math.PI / 2, w: 2.8, bg: '#3e2723', fg: '#f2e6d0' });
      B.npc('customer', -8.3, 1.85, 0, { sit: true });
      B.npc('customer', -8.3, 9.35, Math.PI, { sit: true });
      B.seat(-8.3, 4.85, 0);
      // --- Ticket office and welcome desk (front right).
      B.box(8, 5, 13, 6, 0, 1.05, yellow, 'obst');
      B.box(7.95, 4.95, 13.05, 6.05, 1.05, 1.1, black);
      for (const x of [9.2, 11.8]) { B.box(x - 0.25, 5.6, x + 0.25, 5.65, 1.12, 1.45, B.mat(0x111111)); screen(B, x, 1.28, 5.58, 0.46, 0.28, Math.PI, (c, w, h) => { c.fillStyle = '#0d47a1'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 18px sans-serif'; c.fillText('BILLETTERIE', 10, 30); c.fillRect(10, 44, w * 0.6, 8); c.fillRect(10, 60, w * 0.4, 8); }); }
      B.box(10.3, 5.2, 10.7, 5.5, 1.1, 1.25, B.mat(0xeeeeee));
      ['Halle Tony Garnier', 'Nuits de Fourvière', 'OL – Saint-Étienne'].forEach((t, i) => B.plane(13.97, 2.5, 2 + i * 1.5, 1.1, 1.5, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: posterTexture(t, ['Samedi 20 h', 'Tout l’été', 'Derby !'][i], ['#6a1b9a', '#bf360c', '#0d47a1'][i]) })));
      hangSign(B, 10.5, 4.6, 'BILLETTERIE · ACCUEIL', { w: 3.4 });
      B.npc('seller', 10.5, 6.8, Math.PI, { outfit: STAFF.fnac, name: 'Chloé, à la billetterie' });
      B.act({ x: 10.5, z: 4.3, r: 1.2, label: 'Billetterie : concerts, matchs, spectacles', act: (s) => {
        const g = s.game;
        g.hud.shop('Billetterie Fnac', 'Concerts, matchs et spectacles à Lyon.', TICKETS.map((t) => ({ label: t.label, price: t.price, action: () => {
          if (t.card && s.flags.fnacCard) { g.hud.toast('Vous avez déjà la carte adhérent.'); return false; }
          const ok = s.buy(t.price, () => { if (t.card) s.flags.fnacCard = true; g.hud.toast(t.msg); })();
          if (ok) g.hud.closeShop();
          return ok;
        } })));
      } });
      // --- New releases and prizes (in front of the gates).
      displayTable(B, -4, 4.5, -1.6, 5.7); bookStacks(B, -4, 4.5, -1.6, 5.7, 0.72, 11);
      displayTable(B, 1.6, 4.5, 4, 5.7); bookStacks(B, 1.6, 4.5, 4, 5.7, 0.72, 12);
      displayTable(B, -1.2, 7, 1.2, 8.2); bookStacks(B, -1.2, 7, 1.2, 8.2, 0.72, 13);
      shelfTalker(B, -2.8, 0.95, 4.45, Math.PI, 'Un chef-d’œuvre. Lisez-le cet hiver.');
      shelfTalker(B, 2.8, 0.95, 4.45, Math.PI, 'Le polar de la rentrée, haletant.');
      hangSign(B, -2.8, 5.1, 'NOUVEAUTÉS', { w: 2.2 });
      hangSign(B, 2.8, 5.1, 'MEILLEURES VENTES', { w: 2.4 });
      hangSign(B, 0, 7.6, 'PRIX LITTÉRAIRES', { w: 2.4 });
      B.act({ x: -2.8, z: 3.9, r: 1.0, label: 'Feuilleter une nouveauté', act: (s) => s.doAction('Vous feuilletez…', 2.5, () => s.game.hud.toast(rand.pick(EXCERPTS)), { anim: 'phone', heading: 0 }) });
      B.act({ x: 2.8, z: 3.9, r: 1.0, label: 'Meilleures ventes : acheter un livre', act: (s) => productMenu(s, rand.pick(PICKS)) });
      B.act({ x: 0, z: 6.5, r: 1.0, label: 'Prix Goncourt (22 €)', act: (s) => productMenu(s, PICKS[0]) });
      // --- Columns with price scanners.
      for (const x of [-3.6, 3.0]) {
        B.box(x, 15, x + 0.6, 15.6, 0, H, white, 'obst');
        B.box(x - 0.01, 14.98, x + 0.61, 15.62, 2.6, 2.9, yellow, null, false);
        B.box(x + 0.15, 14.92, x + 0.45, 14.98, 1.25, 1.55, B.mat(0x111111));
        B.plane(x + 0.3, 1.4, 14.91, 0.24, 0.24, Math.PI, new THREE.MeshBasicMaterial({ color: 0x80deea }));
        B.act({ x: x + 0.3, z: 14.3, r: 0.8, label: 'Scanner un article à la borne de prix', act: (s) => { s.game.audio.beep(); s.game.hud.toast(rand.pick(['Prix : 19,99 €. Comme sur l’étiquette.', 'Article inconnu. La borne vous juge.', 'Prix adhérent : 18,99 €. Prix non-adhérent : 19,99 €.'])); } });
      }
      // --- Phones and connected things (left).
      B.box(-14, 11, -13.7, 20, 0.7, 2.3, black);
      B.box(-13.72, 11, -13.68, 20, 2.15, 2.3, yellow, null, false);
      B.solid(-14, 11, -13, 20, 'obst');
      const wallPh = [];
      for (let r = 0; r < 3; r++) for (let z = 11.5; z < 19.6; z += 0.55) wallPh.push([-13.62, z, Math.PI / 2]);
      phoneStands(B, wallPh.map(([x, z, r], i) => [x + 0.04, z, r, i]), 0.95);
      for (const p of PHONES) {
        table(B, p.x - 1, p.z - 0.6, 0xf5f5f5, 0x1a1a1a, 2, 1.2);
        phoneStands(B, [[p.x - 0.6, p.z - 0.2, Math.PI], [p.x - 0.2, p.z - 0.2, Math.PI], [p.x + 0.2, p.z - 0.2, Math.PI], [p.x + 0.6, p.z - 0.2, Math.PI], [p.x - 0.4, p.z + 0.25, 0], [p.x + 0.4, p.z + 0.25, 0]], 0.77, p.name.startsWith('Tablette') ? 'tablet' : p.name.startsWith('Montre') ? 'watch' : 'phone');
        B.act({ x: p.x, z: p.z - 1.15, r: 1.0, label: `${p.name} (${formatMoney(p.price)})`, act: (s) => productMenu(s, p) });
      }
      B.act({ x: -10.5, z: 14.4, r: 0.8, label: 'Prendre un selfie avec le téléphone de démo', act: (s) => s.doAction('Souriez…', 1.6, () => { s.game.audio.click(); s.game.hud.toast(rand.pick(['Le selfie part en fond d’écran du téléphone de démo. Pour toujours.', 'Vous êtes flou. Le téléphone à 1 199 € n’y peut rien.', 'Magnifique. Le vigile apparaît en arrière-plan.'])); }, { anim: 'selfie', heading: 0 }) });
      hangSign(B, -9, 14.3, 'TÉLÉPHONIE · OBJETS CONNECTÉS', { w: 4.2 });
      B.npc('seller', -8.8, 14.4, Math.PI / 2, { outfit: STAFF.fnac, name: 'Karim, conseiller téléphonie' });
      // --- Sound and photo (right).
      B.box(13.7, 10.5, 14, 17, 0.7, 2.6, black);
      B.solid(13, 10.5, 14, 17, 'obst');
      headphoneWall(B, 13.6, 10.5, 17, -1, 4);
      for (const a of AUDIO) {
        table(B, a.x - 1, a.z - 0.6, 0x1a1a1a, 0x1a1a1a, 2, 1.2);
        B.act({ x: a.x, z: a.z - 1.15, r: 1.0, label: `${a.name} (${formatMoney(a.price)})`, act: (s) => productMenu(s, a) });
      }
      // Speakers on the first table, cameras on the second.
      inst(B, UNIT, [[-0.6, 0.18, 0.3, 0.22], [-0.1, 0.12, 0.2, 0.12], [0.35, 0.3, 0.2, 0.2], [0.75, 0.1, 0.25, 0.1]].map(([dx, h, w, d], i) => ({ x: 9 + dx, y: 0.77 + h / 2, z: 11.6, sx: w, sy: h, sz: d, c: [0x263238, 0xc62828, 0x111111, 0x1565c0][i] })), { rough: 0.5 });
      inst(B, UNIT, [-0.6, -0.2, 0.2, 0.6].map((dx, i) => ({ x: 9 + dx, y: 0.83, z: 15.1, sx: 0.13, sy: 0.09, sz: 0.07, c: [0x111111, 0x2b2b2b, 0xb0bec5, 0x111111][i] })), { rough: 0.35, metal: 0.3 });
      inst(B, new THREE.CylinderGeometry(0.035, 0.035, 0.08, 14), [-0.6, -0.2, 0.2, 0.6].map((dx) => ({ x: 9 + dx, y: 0.83, z: 15.07, rx: Math.PI / 2, c: 0x0d0d0d })), { rough: 0.2 });
      B.act({ x: 9, z: 11.6 + 0.75, r: 0.9, label: 'Monter le son de l’enceinte de démo', act: (s) => {
        s.game.audio.melody(); s.game.audio.noiseBurst(1.2, 120, 0.3);
        s._boom = (s._boom || 0) + 1;
        s.game.hud.toast(s._boom > 2 ? 'Karim : « Bon, ça suffit, on n’est pas en boîte de nuit ! »' : 'BOUM BOUM. Tout le rez-de-chaussée sursaute.');
      } });
      B.act({ x: 9, z: 15.1 + 0.75, r: 0.9, label: 'Essayer l’appareil photo hybride', act: (s) => s.doAction('Clic-clac…', 1.4, () => { s.game.audio.click(); s.game.audio.click(); s.game.hud.toast(rand.pick(['Une photo nette du plafond. Bravo.', 'Une photo floue du vigile. Il n’a pas aimé.', 'Une photo de vos chaussures en 45 mégapixels.'])); }, { anim: 'photo', heading: Math.PI }) });
      B.act({ x: 12.7, z: 13.6, r: 0.9, label: 'Essayer le casque à réduction de bruit', act: (s) => s.doAction('♪ Silence absolu…', 4, () => s.game.hud.toast('Plus aucun bruit. Vous n’entendiez même plus le vigile vous parler.'), { anim: 'idle', heading: Math.PI / 2, sound: () => s.game.audio.melody() }) });
      hangSign(B, 9, 13.4, 'SON · PHOTO', { w: 2.6 });
      B.npc('seller', 11.4, 13.4, -Math.PI / 2, { outfit: STAFF.fnac, name: 'Manon, conseillère son' });
      // --- Click & collect, after-sales (back left).
      B.plane(-13.98, 1.3, 23.4, 4.6, 2.3, Math.PI / 2, new THREE.MeshStandardMaterial({ map: lockersTex(), roughness: 0.5, metalness: 0.3 }));
      B.solid(-14, 21, -13, 25.8, 'obst');
      B.box(-11, 22, -7, 23, 0, 1.05, yellow, 'obst');
      B.box(-11.05, 21.95, -6.95, 23.05, 1.05, 1.1, black);
      B.box(-11, 25.2, -7, 25.95, 0, 2.2, B.mat(0x5d5d5d, { metalness: 0.5 }), 'obst');
      const parcels = [];
      for (let k = 0; k < 30; k++) parcels.push({ x: -10.8 + (k % 10) * 0.38, y: 0.25 + Math.floor(k / 10) * 0.7, z: 25.55, sx: 0.32, sy: 0.22 + (k % 3) * 0.08, sz: 0.4, c: k % 5 === 0 ? 0xe1a925 : 0xb08a5a });
      inst(B, UNIT, parcels, { rough: 0.9 });
      hangSign(B, -9, 22.4, 'RETRAIT DE COMMANDES · SAV', { w: 4 });
      B.npc('seller', -9, 23.8, Math.PI, { outfit: STAFF.fnac, name: 'Julien, au retrait' });
      B.act({ x: -9, z: 21.2, r: 1.1, label: 'Retirer une commande (click & collect)', act: (s) => {
        if (s.flags.fnacParcel) { s.game.hud.toast('Julien : « Vous avez déjà eu votre colis, non ? »'); return; }
        s.doAction('« À quel nom, la commande ? »', 2.5, () => {
          s.flags.fnacParcel = true;
          if (rand() < 0.5) s.game.hud.toast('Vous dites « Gnafron ». Julien : « Ah, Gnafron… il est déjà passé ce matin. »');
          else { s.game.hud.toast('Vous inventez un nom… et Julien vous tend un colis ! (pas le vôtre)'); s.stolen.push({ name: 'un colis (pas le vôtre)', value: 120 }); }
        }, { anim: 'talk', heading: 0 });
      } });
      // --- Tills (back right).
      B.box(4, 22, 13, 23, 0, 1.05, yellow, 'obst');
      B.box(3.95, 21.95, 13.05, 23.05, 1.05, 1.1, black);
      const tills = [5.5, 8.5, 11.5].map((x, i) => {
        B.box(x - 0.25, 22.4, x + 0.25, 22.6, 1.1, 1.45, B.mat(0x222222));
        B.box(x + 0.4, 22.1, x + 0.6, 22.3, 1.1, 1.2, B.mat(0x333333));
        const t = B.till({ x, z: 21.3, cash: [400, 900] });
        B.npc('cashier', x, 23.7, Math.PI, { outfit: STAFF.fnac, till: t, name: ['Inès, à la caisse 1', 'Tom, à la caisse 2', 'Sarah, à la caisse 3'][i] });
        return t;
      });
      void tills;
      hangSign(B, 8.5, 21.2, 'CAISSES', { w: 2.4, bg: '#e1a925', fg: '#1a1a1a' });
      queuePosts(B, [[5, 19], [7, 19], [9, 19], [11, 19], [11, 20.4], [9, 20.4], [7, 20.4]]);
      B.plane(8.5, 3.6, 26.38, 9, 1.1, Math.PI, glowMat(muralTex(), 0.3));
      // --- Escalators, lift.
      esc(-0.7, 14, {}, 1);
      esc(0.7, 14, {}, -1);
      B.solid(-2, 14, 2, 22, 'obst');
      ceilingWell(B, -1.6, 1.6, 17.5, 22.3);
      hangSign(B, 0, 13, '↑ 1er ÉTAGE : LIVRES · BD · MANGAS', { w: 4.2, y: H - 0.9 });
      B.act({ x: -0.7, z: 13.2, r: 0.9, label: 'Prendre l’escalator ↑ (1er : livres, BD, mangas)', act: (s) => rideEscalator(s, { x: -0.7, z: 13.4, up: true, edge: 14, label: 'L’escalator monte…', to: { x: -0.7, z: 34.0, h: 0 }, arrive: '1er étage : livres, BD, mangas, Fnac Kids, papeterie.' }) });
      liftDoors(B, -4, 26.4, -1, '0');
      B.act({ x: -4, z: 25.3, r: 1.0, label: 'Appeler l’ascenseur', act: (s) => liftMenu(s, 0) });
      // --- People.
      B.npc('guard', 2.8, 2.9, Math.PI, { outfit: STAFF.guard, name: 'Le vigile' });
      for (const [x, z] of [[-9, 10.5], [0, 10], [7, 13], [-3, 6.5], [8, 19.6]]) B.npc('customer', x, z, rand() * 6);
      for (const [x, z] of [[-9, 10.5], [-7, 14.4], [-11.6, 14.4], [7, 13], [11, 11], [0, 10.5], [-3, 6.5], [3, 6.5], [6, 19.6], [9, 20], [-9, 20.5], [-4, 23.5], [-5.5, 9]]) B.spot(x, z);
      riders(B, [{ x: -0.7, z0: 14, len: 8, up: true, t: 2.5 }, { x: 0.7, z0: 14, len: 8, up: false, t: 5 }]);
      B.light(-8, 6, 0xffe2b8, 42); B.light(8, 9, 0xffffff, 45); B.light(0, 19, 0xfff6ea, 45);
    });

    // ======================= FIRST FLOOR: BOOKS ===============================
    B.zone('livres', 26.5, 52.5, { entry: { x: -0.7, z: 34.2 }, exit: { x: 0.7, z: 33.8 } }, () => {
      const wood = new THREE.MeshStandardMaterial({ map: (() => { const t = woodTexture('#a87b4f'); t.repeat.set(7, 6.5); return t; })(), roughness: 0.6 });
      hplane(B, 0, 0.01, 39.5, 28, 26, wood);
      // Windows on the street (west half), the exhibition (east half).
      for (const x of [-12, -9.2]) windowView(B, sys, x, 2.1, 26.63, 1.6, 2.4, 0);
      [['Planche originale — « Le Pigeon de Bellecour »', 5], ['Planche originale — « Gone no Ken »', 7.4], ['Crayonné — « Traboules », tome 2', 9.8], ['Encrage — « Mémé Praline »', 12.2]].forEach(([t, x], i) => {
        B.plane(x, 2.0, 26.63, 1.84, 1.34, 0, B.mat(0x111111));
        B.plane(x, 2.0, 26.65, 1.7, 1.2, 0, new THREE.MeshStandardMaterial({ map: comicTex(31 + i * 7, t.split('— ')[1].replace(/[«»]/g, '').trim()), roughness: 0.6 }));
        B.act({ x, z: 27.5, r: 0.9, label: 'Regarder la planche exposée', act: (s) => s.game.hud.toast(`Exposition : ${t}. Encre de Chine, 1 heure de travail par case.`) });
      });
      wallText(B, 8.6, 3.35, 26.64, 7.6, 0.45, 0, 'EXPOSITION · PLANCHES ORIGINALES', BLK, YEL);
      // Reading armchairs by the windows.
      for (const x of [-12.2, -9.2]) {
        armchair(B, x, 28.4, 0);
        B.act({ x, z: 29.3, r: 0.8, label: 'S’installer pour lire', act: (s) => { s.sitAt(x, 28.4, 0); s.game.hud.toast(rand.pick(EXCERPTS)); } });
      }
      // Wall of literature (west), islands (novels, crime, SF, paperbacks).
      bookcase(B, -14, 30, -13.4, 51.6, 2.5, { sides: 1, seed: 101, strip: 0xe1a925 });
      wallText(B, -13.38, 2.85, 40.8, 6, 0.4, Math.PI / 2, 'LITTÉRATURE · CLASSIQUES', BLK, YEL);
      const isl = [[-10.8, 30, 'ROMANS', 102], [-10.8, 40.5, 'POLARS · THRILLERS', 103], [-7.8, 30, 'SCIENCE-FICTION · FANTASY', 104], [-7.8, 40.5, 'LIVRES DE POCHE', 105]];
      for (const [x, z, name, seed] of isl) {
        bookcase(B, x, z, x + 0.6, z + 6.5, 1.6, { seed, strip: 0xe1a925, bookH: name === 'LIVRES DE POCHE' ? [0.17, 0.19] : [0.2, 0.3], spine: name === 'LIVRES DE POCHE' ? [0.02, 0.04] : [0.028, 0.06] });
        hangSign(B, x + 0.3, z + 3.25, name, { rot: Math.PI / 2, w: Math.max(2.2, name.length * 0.12) });
        B.act({ x: x + 1.5, z: z + 3.2, r: 1.0, label: `Feuilleter un livre (${name.toLowerCase()})`, act: (s) => s.doAction('Vous feuilletez…', 2.5, () => s.game.hud.toast(rand.pick(EXCERPTS)), { anim: 'phone', heading: -Math.PI / 2 }) });
      }
      // Booksellers' picks.
      for (const [z, k] of [[30.5, 1], [35, 2]]) {
        displayTable(B, -5.6, z, -3.4, z + 1.2);
        bookStacks(B, -5.6, z, -3.4, z + 1.2, 0.72, 40 + k);
        shelfTalker(B, -4.5, 0.95, z - 0.05, Math.PI, k === 1 ? 'Sophie a adoré : un polar lyonnais.' : 'Le livre qui fait rire Gnafron.');
        B.act({ x: -4.5, z: z - 0.6, r: 0.9, label: 'Coups de cœur des libraires', act: (s) => productMenu(s, PICKS[k]) });
      }
      hangSign(B, -4.5, 33, 'COUPS DE CŒUR', { w: 2.4 });
      // Catalogue terminal.
      B.box(-3.3, 35.5, -2.7, 35.8, 0, 1.3, black, 'obst');
      screen(B, -3.0, 1.15, 35.48, 0.4, 0.3, Math.PI, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = YEL; c.fillRect(0, 0, w, 30); c.fillStyle = '#111'; c.font = 'bold 18px sans-serif'; c.fillText('Rechercher', 10, 22); c.strokeRect(10, 50, w - 20, 26); });
      B.act({ x: -3.0, z: 34.9, r: 0.8, label: 'Chercher un livre à la borne', act: (s) => s.doAction('Tap tap tap…', 1.5, () => s.game.hud.toast('« Les pralines cachées de Lyon » : en stock, rayon Tourisme · Lyon (1er étage, au fond à gauche).'), { anim: 'phone', heading: 0 }) });
      // Travel (the guide that marks hidden pralines).
      bookcase(B, -5.8, 44, -3.4, 44.6, 1.5, { seed: 106, strip: 0xe1a925, palette: ['#00838f', '#2e7d32', '#e65100', '#1565c0', '#f5f0e1'] });
      hangSign(B, -4.6, 44.3, 'TOURISME · LYON', { w: 2.2 });
      B.act({ x: -4.6, z: 43.4, r: 1.0, label: 'Livre « Les pralines cachées de Lyon » (12 €)', act: (s) => productMenu(s, { name: 'Les pralines cachées de Lyon', price: 12, desc: 'Le guide qui révèle les cachettes.' }, () => revealPralines(s, 3, 'Le guide')) });
      // Fnac Kids (back left).
      hplane(B, -10, 0.015, 49.7, 7.6, 4.6, new THREE.MeshStandardMaterial({ map: kidsCarpetTex(), roughness: 0.95 }));
      bookcase(B, -13.6, 51.7, -6.6, 52.3, 1.1, { sides: -1, seed: 107, palette: KIDS, bookH: [0.22, 0.3], spine: [0.03, 0.08], pitch: 0.48 });
      table(B, -12.4, 48.3, 0xd7b58a, 0xd7b58a, 2, 1);
      const track = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.02, 4, 32), B.mat(0x8d6e63));
      track.rotation.x = Math.PI / 2; track.scale.set(1.9, 1, 1); track.position.set(-11.4, 0.785, 48.8);
      B.group.add(track);
      inst(B, UNIT, [0, 1, 2, 3].map((k) => ({ x: -11.4 + Math.cos(k * 0.35) * 0.72, y: 0.82, z: 48.8 + Math.sin(k * 0.35) * 0.38, ry: -k * 0.35, sx: 0.12, sy: 0.07, sz: 0.06, c: [0xc62828, 0x1565c0, 0xf9a825, 0x2e7d32][k] })), { rough: 0.6 });
      B.act({ x: -11.4, z: 47.6, r: 1.0, label: 'Jouer avec le circuit de train en bois', act: (s) => s.doAction('Tchou tchou…', 3, () => s.game.hud.toast('Le train déraille. Un enfant vous regarde, déçu.'), { anim: 'work', heading: 0 }) });
      // The giant plush bear (loose: carry it, throw it).
      const bear = new THREE.Group();
      const fur = B.mat(0x9c6b3f, { roughness: 1 });
      const ball = (r, x, y, z, m = fur) => { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m); s.position.set(x, y, z); bear.add(s); };
      ball(0.32, 0, -0.18, 0); ball(0.22, 0, 0.28, 0.02); ball(0.08, -0.16, 0.46, 0); ball(0.08, 0.16, 0.46, 0); ball(0.1, 0, 0.24, 0.2, B.mat(0xd7b58a)); ball(0.03, -0.07, 0.34, 0.19, B.mat(0x111111)); ball(0.03, 0.07, 0.34, 0.19, B.mat(0x111111));
      for (const s of [-1, 1]) { ball(0.11, s * 0.3, -0.05, 0.08); ball(0.12, s * 0.18, -0.44, 0.16); }
      bear.position.set(-8, 0.55, 50.6);
      bear.rotation.y = Math.PI;
      B.prop(bear, { half: [0.34, 0.55, 0.3], mass: 2, name: 'la peluche géante', color: 0x9c6b3f, use: { label: 'Câliner la peluche géante', act: (s2) => s2.doAction('Câlin…', 2, () => s2.heal(5, 'Tout doux. (+5 santé)'), { anim: 'idle' }) } });
      hangSign(B, -10, 49.5, 'FNAC KIDS', { w: 2.4, bg: '#ff7043', fg: '#ffffff' });
      // Comics and manga (east).
      for (const [x, z] of [[4, 29], [9, 29], [4, 32], [9, 32]]) {
        B.box(x, z, x + 4, z + 1, 0, 0.72, black, 'obst');
        const comics = [];
        const rng = makeRng(x * 13 + z);
        for (let u = 0.15; u < 3.9; u += 0.26) for (const side of [-1, 1]) comics.push({ x: x + u, y: 0.8, z: z + 0.5 + side * 0.24, rx: side * -0.35, sx: 0.22, sy: 0.3, sz: 0.012, c: BOOK_COLORS[Math.floor(rng() * BOOK_COLORS.length)] });
        inst(B, UNIT, comics.map((cm) => ({ ...cm, sy: 0.012, sz: 0.3, rx: cm.rx })), { rough: 0.6 });
        B.box(x, z + 0.45, x + 4, z + 0.55, 0.72, 0.95, black);
        B.act({ x: x + 2, z: z - 0.5, r: 1.0, label: 'Feuilleter une BD', act: (s) => s.doAction('Vous feuilletez…', 2.5, () => s.game.hud.toast(rand.pick(BD_LINES)), { anim: 'phone', heading: 0 }) });
      }
      hangSign(B, 8.5, 30.5, 'BANDE DESSINÉE · COMICS', { w: 3.6 });
      bookcase(B, 13.4, 28, 14, 36, 2.3, { sides: -1, seed: 108, palette: MANGA, bookH: [0.17, 0.19], spine: [0.02, 0.032], depth: [0.12, 0.13], name: 'un manga', strip: 0xe53935 });
      wallText(B, 13.38, 2.75, 32, 5, 0.42, -Math.PI / 2, 'MANGAS', '#e53935', '#ffffff');
      B.act({ x: 12.4, z: 31, r: 1.0, label: 'Lire un manga en entier (sur place)', act: (s) => s.doAction('Vous lisez un tome entier…', 7, () => { s.heal(6); s.game.hud.toast('Tome fini. Le vendeur : « Ici, ce n’est pas une bibliothèque ! »'); }, { anim: 'sit', heading: -Math.PI / 2 }) });
      B.npc('customer', 12.5, 34.5, -Math.PI / 2, { sit: true, anim: 'sit', y: -0.42 });
      B.npc('customer', 12.5, 29.4, -Math.PI / 2, { sit: true, anim: 'sit', y: -0.42 });
      // The authors' forum.
      B.box(12, 37.5, 14, 44, 0, 0.22, black, 'obst');
      B.plane(13.97, 2.6, 40.75, 6, 1.7, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: textBoard(['Sophie Gone dédicace', '« Pralines & Châtiments »', 'aujourd’hui à 15 h'], { w: 512, h: 160, bg: YEL, fg: BLK, title: 'RENCONTRE · DÉDICACE', titleColor: BLK, font: 22 }), emissive: 0xffffff, emissiveIntensity: 0.15 }));
      B.box(10.6, 40, 11.6, 41.2, 0, 0.74, black, 'obst');
      bookStacks(B, 10.6, 40, 11.6, 41.2, 0.74, 61, ['#ad1457', '#ad1457', '#1b1b1b']);
      chair(B, 12.2, 40.6, 0x1a1a1a, 0);
      B.npc('seller', 12.2, 40.6, -Math.PI / 2, { anim: 'sit', outfit: { jacket: 0x6d1b3a, bag: null, legs: 'pants', top: 0xf5f0e1, bottom: 0x263238, hat: null }, name: 'Sophie Gone, l’autrice' });
      B.act({ x: 10.0, z: 40.6, r: 1.0, label: 'Faire dédicacer « Pralines & Châtiments » (22 €)', act: (s) => productMenu(s, { name: 'Pralines & Châtiments (dédicacé)', price: 22, desc: 'Le polar lyonnais de Sophie Gone, avec un petit mot.' }, () => s.game.hud.toast('Sophie écrit : « À mon lecteur préféré, qui sent la praline. »')) });
      for (const x of [6.5, 7.6, 8.7]) for (const z of [38.4, 40.6, 42.8]) chair(B, x, z, 0xe1a925, 0);
      B.npc('customer', 7.6, 40.6, Math.PI / 2, { sit: true });
      B.npc('customer', 8.7, 42.8, Math.PI / 2, { sit: true });
      hangSign(B, 8.8, 40.6, 'ESPACE RENCONTRES', { rot: Math.PI / 2, w: 2.8 });
      // Stationery.
      for (const [x, z, k] of [[4, 46, 0], [4, 49, 1], [7.4, 46, 2]]) {
        displayTable(B, x, z, x + 2.2, z + 1.2);
        if (k < 2) inst(B, UNIT, Array.from({ length: 24 }, (_, i) => ({ x: x + 0.25 + (i % 6) * 0.34, y: 0.73 + Math.floor(i / 12) * 0.02, z: z + 0.3 + (Math.floor(i / 6) % 2) * 0.55, sx: 0.15, sy: 0.018, sz: 0.21, c: PAPER[(i + k) % PAPER.length] })), { rough: 0.7 });
      }
      inst(B, new THREE.CylinderGeometry(0.006, 0.006, 0.14, 6), Array.from({ length: 30 }, (_, i) => ({ x: 7.7 + (i % 10) * 0.08, y: 0.79, z: 46.3 + Math.floor(i / 10) * 0.08, rz: 0.15, c: ['#1565c0', '#111', '#c62828', '#2e7d32', '#6a1b9a'][i % 5] })), { rough: 0.4 });
      hplane(B, 9.0, 0.725, 46.8, 0.5, 0.38, new THREE.MeshStandardMaterial({ map: sheetTex(), roughness: 0.9 }));
      bookcase(B, 4, 51.7, 9.5, 52.3, 2.0, { sides: -1, seed: 109, palette: PAPER, bookH: [0.2, 0.28], spine: [0.03, 0.05], name: 'un carnet' });
      B.act({ x: 8.5, z: 45.4, r: 0.9, label: 'Essayer un stylo sur la feuille de test', act: (s) => s.doAction('Gribouillis…', 1.8, () => s.game.hud.toast(rand.pick(['Vous dessinez une praline. Pas mal du tout.', 'Vous signez « Nicolito ». Pour la postérité.', 'Ce stylo ne marche pas. Le suivant non plus.'])), { anim: 'work', heading: 0 }) });
      B.act({ x: 5.1, z: 45.4, r: 0.9, label: 'Carnet en cuir (14 €)', act: (s) => productMenu(s, { name: 'Carnet en cuir', price: 14, desc: 'Pour noter les cachettes de pralines.' }) });
      hangSign(B, 6.5, 47.5, 'PAPETERIE', { w: 2.2 });
      // The bookshop till.
      B.box(10.5, 46, 13.5, 47, 0, 1.05, yellow, 'obst');
      B.box(10.45, 45.95, 13.55, 47.05, 1.05, 1.1, black);
      B.box(11.75, 46.4, 12.25, 46.6, 1.1, 1.45, B.mat(0x222222));
      const t1 = B.till({ x: 12, z: 45.3, cash: [250, 600] });
      B.npc('cashier', 12, 47.7, Math.PI, { outfit: STAFF.fnac, till: t1, name: 'Paul, caisse librairie' });
      hangSign(B, 12, 45.2, 'CAISSE', { w: 1.6, bg: '#e1a925', fg: '#1a1a1a' });
      // Escalators: up from the ground floor (the well), on to the 2nd floor.
      esc(-0.7, 24, { drop: H }, 1);
      esc(0.7, 24, { drop: H }, -1);
      floorWell(B, -1.6, 1.6, 27.5, 32);
      hangSign(B, 0, 33.2, '↓ RDC · ↑ 2e ÉTAGE', { w: 2.8, y: H - 0.9 });
      B.act({ x: 0.7, z: 33.6, r: 0.8, label: 'Prendre l’escalator ↓ (rez-de-chaussée)', act: (s) => rideEscalator(s, { x: 0.7, z: 33.4, up: false, edge: 32, label: 'L’escalator descend…', to: { x: 0.7, z: 12.8, h: Math.PI }, arrive: 'Rez-de-chaussée : café, billetterie, téléphonie, son, caisses.' }) });
      esc(-0.7, 38, {}, 1);
      esc(0.7, 38, {}, -1);
      B.solid(-2, 38, 2, 46, 'obst');
      ceilingWell(B, -1.6, 1.6, 41.5, 46.3);
      B.act({ x: -0.7, z: 37.2, r: 0.9, label: 'Prendre l’escalator ↑ (2e : vinyles, jeux vidéo, informatique)', act: (s) => rideEscalator(s, { x: -0.7, z: 37.4, up: true, edge: 38, label: 'L’escalator monte…', to: { x: -0.7, z: 60.0, h: 0 }, arrive: '2e étage : vinyles, CD, DVD, jeux vidéo, informatique, TV, SAV.' }) });
      liftDoors(B, -4, 26.6, 1, '1');
      B.act({ x: -4, z: 27.7, r: 1.0, label: 'Appeler l’ascenseur', act: (s) => liftMenu(s, 1) });
      // People.
      B.npc('seller', -5, 33.4, -Math.PI / 2, { outfit: STAFF.fnac, name: 'Sophie, libraire' });
      B.npc('seller', 8, 34.4, Math.PI, { outfit: STAFF.fnac, name: 'Hugo, rayon BD' });
      for (const [x, z] of [[-12.2, 36], [-9.2, 44], [-6.2, 38], [6, 31], [5, 45.2]]) B.npc('customer', x, z, rand() * 6);
      for (const [x, z] of [[-12.2, 33], [-9.2, 36], [-6.2, 42], [-12.2, 45], [-9.2, 48.4], [-4.5, 39.5], [6, 31], [10, 31.2], [7, 36.2], [5, 45.2], [8, 48.6], [5, 39.6], [-2.6, 49]]) B.spot(x, z);
      riders(B, [{ x: -0.7, z0: 38, len: 8, up: true, t: 4 }]);
      B.light(-8, 38, 0xfff1dc, 42); B.light(8, 38, 0xfff1dc, 42); B.light(0, 47, 0xfff6ea, 38);
    });

    // ======================= SECOND FLOOR: MUSIC, GAMES, TECH =================
    B.zone('multimedia', 52.5, 80, { entry: { x: -0.7, z: 60.2 }, exit: { x: 0.7, z: 59.8 } }, () => {
      hplane(B, 0, 0.01, 65.3, 28, 25.6, new THREE.MeshStandardMaterial({ map: (() => { const t = tileTexture('#262626', '#2c2c2c', 4, 'rgba(0,0,0,0.4)'); t.repeat.set(7, 6.4); return t; })(), roughness: 0.5 }));
      // Yellow walkway lines.
      for (const z of [59.2, 70.6]) hplane(B, 0, 0.014, z, 26, 0.08, B.mat(0xe1a925, { roughness: 0.6 }));
      // --- Vinyl (west): crates on low tables, by genre.
      const genres = ['ROCK', 'JAZZ', 'CHANSON FRANÇAISE', 'ÉLECTRO', 'HIP-HOP', 'CLASSIQUE'];
      [56, 60.4, 64.8].forEach((z, row) => {
        B.box(-12.5, z, -4.5, z + 1.2, 0, 0.62, B.mat(0x3e2723, { roughness: 0.7 }), 'obst');
        const lps = [];
        const rng = makeRng(200 + row);
        for (const side of [0.3, 0.9]) {
          for (let x = -12.35; x < -4.65; x += 0.024) {
            if ((x + 12.35) % 1.33 < 0.06) continue;
            lps.push({ x, y: 0.62 + 0.16, z: z + side, rz: 0.12 + rng() * 0.08, sx: 0.006, sy: 0.31, sz: 0.31, c: `hsl(${Math.floor(rng() * 360)},${40 + rng() * 40}%,${25 + rng() * 45}%)` });
          }
        }
        inst(B, UNIT, lps, { rough: 0.5 });
        for (let k = 0; k < 6; k++) {
          const cx = -12.5 + k * 1.333;
          B.box(cx, z, cx + 0.03, z + 1.2, 0.62, 0.95, B.mat(0x2b1b14), null, false);
          if (k % 2 === 0) wallText(B, cx + 0.67, 1.05, z - 0.01, 1.2, 0.18, Math.PI, genres[(row * 2 + k / 2) % genres.length], YEL, BLK, 0.2);
        }
        B.act({ x: -8.5, z: z - 0.55, r: 1.4, label: 'Fouiller les bacs de vinyles', act: (s) => s.doAction('Vous fouillez les bacs…', 2.2, () => {
          const [artist, title, year] = rand.pick(VINYLS);
          productMenu(s, { name: `Vinyle ${artist} — « ${title} » (${year})`, price: 25 + Math.floor(rand() * 15), desc: 'Réédition 180 g, pochette ouvrante.' });
        }, { anim: 'work', heading: 0 }) });
      });
      hangSign(B, -8.5, 60.9, 'VINYLES', { w: 2.4 });
      // CD wall (west wall).
      B.box(-14, 54, -13.6, 76, 0, 2.3, black, 'obst');
      for (let lv = 0; lv < 5; lv++) {
        const y = 0.35 + lv * 0.4;
        B.box(-13.62, 54, -13.4, 76, y - 0.02, y, B.mat(0x333333), null, false);
        const t = spinesTex(BOOK_COLORS, 300 + lv); t.repeat.set(9, 1);
        B.plane(-13.45, y + 0.075, 65, 22, 0.14, Math.PI / 2, new THREE.MeshStandardMaterial({ map: t, roughness: 0.4 }));
      }
      B.solid(-14, 54, -13, 76, 'obst');
      wallText(B, -13.58, 2.75, 60, 4, 0.4, Math.PI / 2, 'CD · MUSIQUE', BLK, YEL);
      B.act({ x: -12.6, z: 66, r: 1.2, label: 'Chercher un CD', act: (s) => s.game.hud.toast(rand.pick(['Vous trouvez un CD de Pralinator dédicacé. 3 €, en promo.', 'Le classement alphabétique est… créatif.', 'Il ne reste que des best-of de Noël. En octobre.'])) });
      // Listening station with two turntables.
      B.box(-13.2, 68, -10.4, 69.2, 0, 0.95, black, 'obst');
      for (const [x, k] of [[-12.4, 0], [-11.1, 1]]) {
        B.box(x - 0.24, 68.35, x + 0.24, 68.85, 0.95, 1.03, B.mat(0x2b2b2b, { metalness: 0.4 }));
        const platter = B.cyl(x - 0.03, 68.6, 0.16, 1.03, 1.05, B.mat(0x111111, { roughness: 0.3 }), null, 24);
        B.fx[`platter${k}`] = platter;
        B.box(x + 0.15, 68.42, x + 0.18, 68.78, 1.05, 1.07, steel);
        B.act({ x, z: 67.4, r: 0.8, label: 'Écouter un vinyle à la platine', act: (s) => {
          const [artist, title] = rand.pick(VINYLS);
          s.doAction(`♪ ${artist} — ${title}`, 4.5, () => s.game.hud.toast(`${artist} : pas mal du tout. Le disquaire hoche la tête.`), { anim: 'idle', heading: 0, sound: () => s.game.audio.melody() });
        } });
      }
      hangSign(B, -11.8, 68.6, 'ÉCOUTE', { w: 1.6 });
      // DVD / Blu-ray islands.
      for (const z of [72.5, 75.6]) {
        B.box(-12.5, z, -4.5, z + 0.6, 0, 1.6, B.mat(0x222222), 'obst');
        for (let lv = 0; lv < 4; lv++) {
          for (const side of [-1, 1]) {
            const t = spinesTex(['#0d47a1', '#111', '#b71c1c', '#1565c0', '#eeeeee', '#263238'], 400 + lv + z, 90); t.repeat.set(4, 1);
            B.plane(-8.5, 0.3 + lv * 0.36, z + 0.3 + side * 0.31, 8, 0.2, side > 0 ? 0 : Math.PI, new THREE.MeshStandardMaterial({ map: t, roughness: 0.45 }));
          }
        }
        B.act({ x: -8.5, z: z - 0.55, r: 1.3, label: 'Lire le résumé d’un film', act: (s) => s.game.hud.toast(rand.pick(FILMS)) });
      }
      hangSign(B, -8.5, 74, 'DVD · BLU-RAY · 4K', { w: 3 });
      B.npc('seller', -8.5, 58.6, Math.PI / 2, { outfit: STAFF.fnac, name: 'Vincent, le disquaire' });
      // --- Gaming (east): demo stations on the wall.
      const demos = [
        { z: 56, title: 'GONE KART', kind: 'kart', play: (s) => s.doMeter('Gone Kart : prenez le virage de Fourvière (E au bon moment)', 1.1, [0.62, 0.78], (res) => s.game.hud.toast(res === 'parfait' ? 'Virage parfait ! Record du tour de la borne.' : res === 'tôt' ? 'Trop tôt : vous finissez dans la Saône.' : 'Trop tard : le kart d’un gamin de 9 ans vous double.'), { anim: 'work', heading: Math.PI / 2 }) },
        { z: 60, title: 'QUENELLE QUEST', kind: 'rpg', play: (s) => s.doAction('Vous parlez à tous les personnages…', 5, () => s.game.hud.toast(rand.pick(['Vous gagnez un niveau en vendant des quenelles.', 'Quête accomplie : retrouver le chat de Gnafron.', 'Vous avez joué 5 minutes à régler les options.'])), { anim: 'work', heading: Math.PI / 2 }) },
        { z: 64, title: 'GUIGNOL FIGHTER', kind: 'fight', play: (s) => s.doMeter('Guignol Fighter : placez le coup de bâton (E)', 1.5, [0.45, 0.58], (res) => { s.game.audio.punch(); s.game.hud.toast(res === 'parfait' ? 'K.O. ! Le gamin à côté vous demande votre secret.' : 'Le gendarme vous met une raclée. Comme dans le spectacle.'); }, { anim: 'work', heading: Math.PI / 2 }) },
      ];
      for (const d of demos) {
        B.box(13.3, d.z - 0.8, 14, d.z + 0.8, 0, 0.7, black, 'obst');
        B.box(13.92, d.z - 0.86, 14, d.z + 0.86, 1.06, 2.0, B.mat(0x0a0a0a));
        screen(B, 13.9, 1.53, d.z, 1.6, 0.9, -Math.PI / 2, gameScreen(d.title, d.kind));
        B.box(13.45, d.z - 0.25, 13.8, d.z + 0.25, 0.7, 0.78, B.mat(0xf5f5f5));
        chair(B, 12.3, d.z, 0x111111, 0);
        B.act({ x: 12.2, z: d.z, r: 0.9, label: `Jouer à « ${d.title} » (borne de démo)`, act: d.play });
      }
      hangSign(B, 11.5, 60, 'GAMING', { rot: Math.PI / 2, w: 2 });
      B.npc('customer', 12.3, 56, Math.PI / 2, { sit: true });
      B.npc('customer', 12.3, 64, Math.PI / 2, { sit: true });
      // Virtual reality.
      hplane(B, 5.5, 0.015, 56.5, 3, 3, new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#111'; c.fillRect(0, 0, w, h); c.strokeStyle = YEL; c.lineWidth = 6; c.strokeRect(4, 4, w - 8, h - 8); c.fillStyle = YEL; c.font = 'bold 18px sans-serif'; c.fillText('ZONE VR', 26, 70); }), roughness: 0.9 }));
      B.box(4.1, 54.2, 4.5, 54.6, 0, 1.1, black, 'obst');
      B.box(4.12, 54.25, 4.48, 54.55, 1.1, 1.22, B.mat(0xf5f5f5));
      hangSign(B, 5.5, 56.5, 'RÉALITÉ VIRTUELLE', { w: 2.6 });
      B.act({ x: 5.5, z: 56.5, r: 1.1, label: 'Essayer le casque de réalité virtuelle', act: (s) => s.doAction('Vous êtes… sur la Lune ?', 5, () => {
        s.game.cam.shake = 0.4;
        s.game.hud.toast(rand.pick(['Vous esquivez un astéroïde et percutez un présentoir. Le vendeur soupire.', 'Grand huit virtuel : vous avez la nausée pour de vrai.', 'Vous visitez Fourvière en VR. C’est à 800 m, pourtant.']));
      }, { anim: 'look', heading: 0 }) });
      // Retro arcade cabinets (against the floor's front wall).
      for (const [x, name, hue] of [[8.6, 'GONE BLASTER', 280], [10.0, 'TRABOULE RUN', 150]]) {
        B.box(x - 0.4, 53, x + 0.4, 53.8, 0, 1.75, B.mat(hue > 200 ? 0x4a148c : 0x1b5e20, { roughness: 0.5 }), 'obst');
        B.box(x - 0.4, 53.8, x + 0.4, 54.1, 0.9, 1.0, B.mat(0x111111));
        B.plane(x, 1.35, 53.81, 0.56, 0.42, 0, glowMat(arcadeTex(name, hue), 0.9));
        B.plane(x, 1.95, 53.81, 0.76, 0.2, 0, glowMat(textTex(name, '#111', `hsl(${hue},90%,60%)`, 256, 64), 0.9));
        B.box(x - 0.4, 53, x + 0.4, 53.8, 1.75, 2.1, B.mat(0x111111));
        B.act({ x, z: 54.7, r: 0.8, label: `Jouer à la borne d’arcade « ${name} » (1 €)`, act: (s) => {
          if (s.game.money < 1) { s.game.hud.toast('Il faut une pièce de 1 €.'); return; }
          s.game.addMoney(-1); s.game.audio.cash();
          s.doMeter(`${name} : tirez au bon moment (E)`, 1.3, [0.48, 0.6], (res) => {
            if (res === 'parfait') { s.game.audio.pass(); s.game.hud.toast('NEW HIGH SCORE ! Vous entrez « NIC » au tableau.'); }
            else { s.game.audio.fail(); s.game.hud.toast('GAME OVER. Insérez une pièce.'); }
          }, { anim: 'work', heading: Math.PI });
        } });
      }
      hangSign(B, 9.3, 55.3, 'RÉTRO', { w: 1.4 });
      // Games on shelves, consoles.
      bookcase(B, 4, 61, 11, 61.6, 1.6, { seed: 201, palette: GAMES, bookH: [0.17, 0.19], spine: [0.03, 0.04], depth: [0.13, 0.14], name: 'un jeu vidéo', strip: 0xe1a925 });
      B.act({ x: 11.8, z: 61.3, r: 0.9, label: 'Jeu « Gran Theft Praline » (69,99 €)', act: (s) => productMenu(s, { name: 'Gran Theft Praline', price: 70, desc: 'Un jeu où l’on cherche des pralines dans Lyon. Vous y jouez déjà, non ?' }, () => s.game.hud.toast('Le jeu dans le jeu. Vous avez un vertige.')) });
      displayTable(B, 4, 64, 6.4, 65.2);
      inst(B, UNIT, [[4.5, 64.4, 0.45, 0.12, 0.35, 0xf5f5f5], [5.2, 64.4, 0.4, 0.1, 0.3, 0x111111], [5.9, 64.4, 0.4, 0.1, 0.3, 0xc62828], [4.6, 64.85, 0.22, 0.08, 0.15, 0x1565c0], [5.3, 64.85, 0.22, 0.08, 0.15, 0x111111]].map(([x, z, w, h, d, c]) => ({ x, y: 0.72 + h / 2, z, sx: w, sy: h, sz: d, c })), { rough: 0.4 });
      B.act({ x: 5.2, z: 63.4, r: 0.9, label: 'Consoles et manettes', act: (s) => s.game.hud.shop('Consoles', 'Le rayon gaming.', [
        { label: 'Console de salon', price: 549, action: () => { const ok = s.buy(549, () => s.game.hud.toast('Console achetée. Le carton ne rentre pas dans votre poche.'))(); if (ok) s.game.hud.closeShop(); return ok; } },
        { label: 'Manette sans fil', price: 69, action: () => { const ok = s.buy(69, () => s.game.hud.toast('Manette achetée.'))(); if (ok) s.game.hud.closeShop(); return ok; } },
        { label: 'Glisser une manette dans votre poche (vol)', price: 0, action: () => { s.game.hud.closeShop(); s.steal({ name: 'une manette', value: 69 }); return true; } },
      ]) });
      hangSign(B, 7.5, 61.3, 'JEUX VIDÉO', { w: 2.2 });
      B.npc('seller', 8.6, 58.4, Math.PI / 2, { outfit: STAFF.fnac, name: 'Yanis, rayon gaming' });
      // Computers.
      for (const [x, z] of [[4, 67.6], [7.4, 67.6]]) {
        table(B, x, z, 0xf5f5f5, 0x1a1a1a, 2.4, 1.2);
        laptop(B, x + 0.6, z + 0.6, Math.PI, 0.77);
        laptop(B, x + 1.8, z + 0.6, Math.PI, 0.77);
      }
      table(B, 4, 72, 0xf5f5f5, 0x1a1a1a, 2.4, 1.2);
      B.box(4.9, 72.7, 5.5, 72.75, 0.8, 1.2, B.mat(0x111111));
      screen(B, 5.2, 1.0, 72.68, 0.56, 0.34, Math.PI, (c, w, h) => { const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#00bcd4'); gr.addColorStop(1, '#3f51b5'); c.fillStyle = gr; c.fillRect(0, 0, w, h); });
      hangSign(B, 6.7, 68.2, 'INFORMATIQUE', { w: 2.4 });
      // The TV wall (back wall): every screen shows the same picture.
      const tvc = document.createElement('canvas');
      tvc.width = 256; tvc.height = 144;
      const tvt = new THREE.CanvasTexture(tvc);
      tvt.colorSpace = THREE.SRGBColorSpace;
      drawTvWall(tvc, 0, 0);
      B.fx.tv = { c: tvc, t: tvt };
      const tvm = new THREE.MeshStandardMaterial({ map: tvt, emissive: 0xffffff, emissiveMap: tvt, emissiveIntensity: 0.85 });
      B.box(3.6, 77, 13.6, 77.7, 0, 0.5, black, 'obst');
      for (const [x, y] of [[5.3, 1.45], [8.6, 1.45], [11.9, 1.45], [5.3, 3.05], [8.6, 3.05], [11.9, 3.05]]) {
        B.box(x - 1.5, 77.62, x + 1.5, 77.7, y - 0.8, y + 0.8, B.mat(0x050505));
        B.plane(x, y, 77.61, 2.9, 1.6, Math.PI, tvm);
      }
      hangSign(B, 8.6, 75.4, 'TV · HOME CINÉMA', { w: 2.8 });
      B.act({ x: 8.6, z: 76.1, r: 1.3, label: () => `Changer la chaîne du mur d’écrans (${TV_SCENES[B.fx.ch]})`, act: (s) => { B.fx.ch = (B.fx.ch + 1) % TV_SCENES.length; s.game.audio.click(); } });
      // After-sales and repairs (back centre), with its till.
      B.box(-3, 74, 2, 75, 0, 1.05, yellow, 'obst');
      B.box(-3.05, 73.95, 2.05, 75.05, 1.05, 1.1, black);
      B.box(-3, 77.1, 2, 77.9, 0, 2.2, B.mat(0x5d5d5d, { metalness: 0.4 }), 'obst');
      inst(B, UNIT, Array.from({ length: 24 }, (_, i) => ({ x: -2.7 + (i % 8) * 0.6, y: 0.3 + Math.floor(i / 8) * 0.7, z: 77.5, sx: 0.5, sy: 0.25, sz: 0.5, c: [0x1565c0, 0x2e7d32, 0xe1a925][i % 3] })), { rough: 0.6 });
      B.box(-1.5, 74.3, -0.9, 74.7, 1.1, 1.14, B.mat(0x111111));
      const tSav = B.till({ x: 0.8, z: 73.3, cash: [200, 500] });
      B.npc('cashier', 0.8, 75.9, Math.PI, { outfit: STAFF.fnac, till: tSav, name: 'Medhi, technicien SAV' });
      hangSign(B, -0.5, 73.6, 'SAV · ATELIER', { w: 2.4 });
      B.act({ x: -1.2, z: 73.3, r: 0.9, label: 'SAV : faire réparer votre téléphone (29 €)', act: (s) => productMenu(s, { name: 'Réparation express', price: 29, desc: 'Écran, batterie, ou juste un bon coup de chiffon.' }, () => s.doAction('Medhi démonte, souffle, remonte…', 3, () => s.game.hud.toast('Comme neuf. Medhi : « Il y avait une praline coincée dans le port de charge. »'), { anim: 'idle' })) });
      // Escalators from the 1st floor, the lift.
      esc(-0.7, 50, { drop: H }, 1);
      esc(0.7, 50, { drop: H }, -1);
      floorWell(B, -1.6, 1.6, 53.5, 58);
      hangSign(B, 0, 59.2, '↓ 1er ÉTAGE · RDC', { w: 2.8, y: H - 0.9 });
      B.act({ x: 0.7, z: 59.6, r: 0.8, label: 'Prendre l’escalator ↓ (1er : livres)', act: (s) => rideEscalator(s, { x: 0.7, z: 59.4, up: false, edge: 58, label: 'L’escalator descend…', to: { x: 0.7, z: 36.8, h: Math.PI }, arrive: '1er étage : livres, BD, mangas, Fnac Kids, papeterie.' }) });
      liftDoors(B, -4, 52.6, 1, '2');
      B.act({ x: -4, z: 53.7, r: 1.0, label: 'Appeler l’ascenseur', act: (s) => liftMenu(s, 2) });
      // People.
      B.npc('guard', 2.6, 66, 0, { outfit: STAFF.guard, name: 'Le vigile du 2e' });
      for (const [x, z] of [[-8.5, 62.8], [-6, 70.8], [6, 66.4], [9, 74.6]]) B.npc('customer', x, z, rand() * 6);
      for (const [x, z] of [[-8.5, 58.8], [-8.5, 62.8], [-6, 67], [-10, 71], [-6, 74.4], [5.5, 59.6], [8, 63], [6.5, 66.4], [6, 70.8], [10, 74.6], [3.2, 76.2], [-2.5, 67]]) B.spot(x, z);
      B.light(-8, 63, 0xffffff, 44); B.light(8, 62, 0xe8f0ff, 44); B.light(2, 73, 0xffffff, 40);
    });
  },
  update(s, dt) {
    const B = s.current.B, fx = B.fx;
    for (const e of fx.esc) e.t.offset.y -= e.dir * dt * 1.35;
    updateRiders(s, dt);
    if (s.zoneNow && s.zoneNow.name === 'multimedia') {
      fx.tvT += dt;
      if (fx.tvT > 0.08) { fx.tvAcc = (fx.tvAcc || 0) + fx.tvT; fx.tvT = 0; drawTvWall(fx.tv.c, fx.tvAcc, fx.ch); fx.tv.t.needsUpdate = true; }
      if (fx.platter0) { fx.platter0.rotation.y += dt * 3.5; fx.platter1.rotation.y += dt * 3.5; }
    }
  },
};
