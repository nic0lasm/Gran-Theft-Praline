// Small public equipment of place Bellecour and its pavements, where
// OpenStreetMap maps it (osmBellecourPlace.json): the defibrillators out of
// doors (each a green cabinet on a post), the heritage panel « La statue de Louis
// XIV » with its text and the e-scooter bays painted on the pavements, a
// few scooters parked in them, the iron guards round the young plane
// trees of the east pavement, the delivery bays of the south side (yellow
// paint, their sign with the hours), the textile collection container
// and the posts of the motorbike bay (the Métropole's inventory); and the
// same in the rue de la République slice (world.planSliceKit), with its
// defibrillators on their building's front and its post boxes. All on one
// atlas: one merged mesh, one for the scooter bays' paint, one for the
// delivery bays'.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { makeCanvas, SANS, SERIF } from './frontKit.js';
import { makeRng } from '../util.js';

const W = 1024, H = 640;
// Atlas rectangles [x, y, w, h] (canvas pixels, y down).
const R = {
  aed: [0, 0, 256, 336], panel: [256, 0, 512, 358], noPark: [768, 0, 128, 128],
  sauf: [[768, 128, 256, 80], [768, 208, 256, 80], [0, 520, 256, 80], [256, 520, 256, 80], [512, 520, 256, 80], [768, 520, 256, 80]], textile: [768, 288, 256, 160], post: [0, 336, 96, 112],
};
// Flat colours, 32 px patches along y 448.
const PATCH = ['#0a8a46', '#2e3135', '#151515', '#9fbccb', '#2b2e31', '#e3e4df', '#f2c200', '#9a9fa3'];
const GREEN = 0, ANTH = 1, RUBBER = 2, BLUEGREY = 3, DECK = 4, OFFWHITE = 5, YELLOW = 6, GALV = 7;

// Lines of text that fit a width.
function wrap(g, text, width) {
  const lines = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > width && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

// The hours of a delivery bay, as on its sign: [8, 19] -> "8 h - 19 h".
const hoursText = (h) => (h ? `${h[0]} h - ${h[1]} h` : '');

function drawAtlas(panelText, saufs = []) {
  const c = makeCanvas(W, H), g = c.getContext('2d'), rng = makeRng(125);
  g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  PATCH.forEach((col, k) => { g.fillStyle = col; g.fillRect(k * 32, 448, 32, 32); });

  // The defibrillator's cabinet: the heart with its flash and the cross,
  // the word, the window over the yellow device, the handle.
  {
    const [x, y, w, h] = R.aed;
    g.fillStyle = '#0a8a46'; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, y + h - 8, w, 8);
    const hx = x + 118, hy = y + 34;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(hx, hy + 30);
    g.bezierCurveTo(hx - 8, hy - 6, hx - 62, hy - 4, hx - 60, hy + 34);
    g.bezierCurveTo(hx - 58, hy + 62, hx - 22, hy + 82, hx, hy + 104);
    g.bezierCurveTo(hx + 22, hy + 82, hx + 58, hy + 62, hx + 60, hy + 34);
    g.bezierCurveTo(hx + 62, hy - 4, hx + 8, hy - 6, hx, hy + 30);
    g.fill();
    g.fillStyle = '#0a8a46';
    g.beginPath();
    g.moveTo(hx + 8, hy + 18); g.lineTo(hx - 20, hy + 60); g.lineTo(hx - 2, hy + 60); g.lineTo(hx - 12, hy + 96);
    g.lineTo(hx + 22, hy + 48); g.lineTo(hx + 4, hy + 48); g.lineTo(hx + 16, hy + 18);
    g.closePath(); g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(x + 192, y + 22, 12, 40); g.fillRect(x + 178, y + 36, 40, 12);
    g.font = `bold 23px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('DÉFIBRILLATEUR', x + w / 2, y + 164);
    g.font = `16px ${SANS}`;
    g.fillText('En cas d\'arrêt cardiaque', x + w / 2, y + 190);
    // The window: dark glass, the device behind it, a reflection.
    const wx = x + 34, wy = y + 208, ww = w - 68, wh = 104;
    g.fillStyle = '#16211d'; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = '#e8a321'; g.fillRect(wx + 40, wy + 16, ww - 80, wh - 26);
    g.fillStyle = '#3a3b3d'; g.fillRect(wx + 56, wy + 28, ww - 112, 30);
    g.fillStyle = '#c62f2a'; g.beginPath(); g.arc(wx + ww / 2, wy + 74, 9, 0, Math.PI * 2); g.fill();
    const gr = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
    gr.addColorStop(0, 'rgba(255,255,255,0.28)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.04)'); gr.addColorStop(1, 'rgba(255,255,255,0.12)');
    g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
    g.strokeStyle = '#d8dcda'; g.lineWidth = 4; g.strokeRect(wx, wy, ww, wh);
    g.fillStyle = '#d8dcda'; g.fillRect(x + w - 22, y + 230, 8, 60);
  }

  // The heritage panel: its title on a dark red band, an engraving of the
  // statue, the text.
  {
    const [x, y, w, h] = R.panel;
    g.fillStyle = '#efe8d8'; g.fillRect(x, y, w, h);
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(90,70,40,${0.02 + rng() * 0.04})`; g.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 2, 1); }
    g.fillStyle = '#6b1f2a'; g.fillRect(x, y, w, 56);
    g.fillStyle = '#f6efe2'; g.font = `bold 30px ${SERIF}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(panelText.name || '', x + 18, y + 29);
    g.fillStyle = '#6b5a48'; g.font = `italic 17px ${SERIF}`;
    g.fillText('Place Bellecour', x + 18, y + 76);
    // The engraving: the rider on the horse on the high pedestal, hatched.
    const ex = x + 16, ey = y + 96, ew = 170, eh = 244;
    g.fillStyle = '#ddcba6'; g.fillRect(ex, ey, ew, eh);
    g.strokeStyle = 'rgba(92,70,44,0.35)'; g.lineWidth = 1;
    for (let k = 0; k < eh; k += 5) { g.beginPath(); g.moveTo(ex, ey + k); g.lineTo(ex + ew, ey + k + 18); g.stroke(); }
    g.fillStyle = '#5c472f';
    g.fillRect(ex + 46, ey + 148, 80, 84); // pedestal
    g.fillRect(ex + 38, ey + 140, 96, 10); g.fillRect(ex + 34, ey + 226, 104, 10);
    g.fillStyle = '#ddcba6'; g.fillRect(ex + 58, ey + 166, 56, 44);
    g.fillStyle = '#5c472f';
    g.beginPath(); g.ellipse(ex + 86, ey + 104, 34, 15, -0.1, 0, Math.PI * 2); g.fill(); // horse
    g.beginPath(); g.moveTo(ex + 112, ey + 98); g.lineTo(ex + 128, ey + 66); g.lineTo(ex + 140, ey + 70); g.lineTo(ex + 124, ey + 104); g.fill();
    g.beginPath(); g.ellipse(ex + 136, ey + 68, 10, 6, 0.6, 0, Math.PI * 2); g.fill();
    g.lineWidth = 5; g.strokeStyle = '#5c472f';
    for (const [a, b, c2, d] of [[62, 112, 54, 140], [72, 114, 70, 140], [102, 112, 112, 140], [112, 110, 128, 124]]) { g.beginPath(); g.moveTo(ex + a, ey + b); g.lineTo(ex + c2, ey + d); g.stroke(); }
    g.beginPath(); g.moveTo(ex + 54, ey + 100); g.quadraticCurveTo(ex + 36, ey + 110, ex + 40, ey + 128); g.stroke(); // tail
    g.fillRect(ex + 80, ey + 60, 14, 34); // rider
    g.beginPath(); g.arc(ex + 87, ey + 54, 7, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(ex + 92, ey + 68); g.lineTo(ex + 116, ey + 56); g.stroke(); // arm and baton
    g.strokeStyle = '#8a7556'; g.lineWidth = 2; g.strokeRect(ex, ey, ew, eh);
    // The text.
    g.fillStyle = '#2b2520'; g.font = `17px ${SERIF}`; g.textBaseline = 'alphabetic';
    // (OpenStreetMap's copy of the text runs some words together: the
    // spaces back after the commas and before the years)
    const text = (panelText.text || '').replace(/([,;])(?=\S)/g, '$1 ').replace(/([a-zé])(\d)/g, '$1 $2');
    const lines = wrap(g, text, w - ew - 52);
    lines.slice(0, 12).forEach((l, i) => g.fillText(l, ex + ew + 18, ey + 18 + i * 22));
    g.fillStyle = '#6b1f2a'; g.fillRect(x, y + h - 6, w, 6);
  }

  // The no-parking sign (blue disc, red ring and bar) and its plates
  // « SAUF LIVRAISONS », with the hours where the bay has some.
  {
    const [x, y, w] = R.noPark, cx = x + w / 2, cy = y + w / 2;
    g.fillStyle = '#9a9fa3'; g.fillRect(x, y, w, w);
    g.fillStyle = '#c8102e'; g.beginPath(); g.arc(cx, cy, 63, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1f4e9c'; g.beginPath(); g.arc(cx, cy, 49, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(cx, cy); g.rotate(Math.PI / 4);
    g.fillStyle = '#c8102e'; g.fillRect(-52, -7, 104, 14);
    g.restore();
    saufs.slice(0, R.sauf.length).forEach((h, i) => {
      const [px, py, pw, ph] = R.sauf[i];
      g.fillStyle = '#ffffff'; g.fillRect(px, py, pw, ph);
      g.strokeStyle = '#151515'; g.lineWidth = 4; g.strokeRect(px + 4, py + 4, pw - 8, ph - 8);
      g.fillStyle = '#151515'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `bold 25px ${SANS}`;
      g.fillText('SAUF LIVRAISONS', px + pw / 2, py + (h ? 28 : ph / 2));
      if (h) { g.font = `bold 24px ${SANS}`; g.fillText(hoursText(h), px + pw / 2, py + 56); }
    });
  }
  // The post box's front: the slot under its hood, LA POSTE, the plate of
  // the collection times (too small to read; no mark).
  {
    const [x, y, w, h] = R.post;
    g.fillStyle = '#f2c200'; g.fillRect(x, y, w, h);
    g.fillStyle = '#1d1d1b'; g.fillRect(x + 12, y + 14, w - 24, 9);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 8, y + 10, w - 16, 3);
    g.fillStyle = '#1f3f8f'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold 15px ${SANS}`; g.fillText('LA POSTE', x + w / 2, y + 42);
    g.font = `11px ${SANS}`; g.fillText('Lettres', x + w / 2, y + 30);
    g.fillStyle = '#f4f4ee'; g.fillRect(x + 20, y + 60, w - 40, 36);
    g.fillStyle = '#1f3f8f'; g.fillRect(x + 20, y + 60, w - 40, 7);
    g.fillStyle = '#8a8a86';
    for (let k = 0; k < 4; k++) g.fillRect(x + 25, y + 72 + k * 6, w - 50 - (k % 2) * 12, 2);
    for (let k = 0; k < 120; k++) { g.fillStyle = `rgba(60,50,20,${0.04 + rng() * 0.06})`; g.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 3, 1); }
  }
  // The textile container's front: what goes in, a pictogram of a shirt,
  // on white under a green band (no organisation's name or mark).
  {
    const [x, y, w, h] = R.textile;
    g.fillStyle = '#eef0ec'; g.fillRect(x, y, w, h);
    g.fillStyle = '#2f7d3b'; g.fillRect(x, y, w, 34);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold 21px ${SANS}`; g.fillText('TEXTILES', x + w / 2, y + 18);
    g.fillStyle = '#2f7d3b'; g.font = `bold 17px ${SANS}`;
    g.fillText('Vêtements · Linge de maison', x + w / 2, y + 116);
    g.fillText('Chaussures (par paires)', x + w / 2, y + 138);
    g.beginPath();
    const sx = x + w / 2, sy = y + 48;
    g.moveTo(sx - 16, sy); g.lineTo(sx - 38, sy + 14); g.lineTo(sx - 30, sy + 28); g.lineTo(sx - 22, sy + 24);
    g.lineTo(sx - 22, sy + 52); g.lineTo(sx + 22, sy + 52); g.lineTo(sx + 22, sy + 24); g.lineTo(sx + 30, sy + 28);
    g.lineTo(sx + 38, sy + 14); g.lineTo(sx + 16, sy); g.quadraticCurveTo(sx, sy + 12, sx - 16, sy); g.fill();
    for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(60,60,50,${0.03 + rng() * 0.05})`; g.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 3, 1); }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// The delivery bays' yellow paint: a solid square for the broken lines,
// the word LIVRAISON.
function deliveryTexture() {
  const c = makeCanvas(1024, 128), g = c.getContext('2d'), rng = makeRng(127);
  g.fillStyle = '#f2c200'; g.fillRect(0, 0, 96, 128);
  g.font = `bold 112px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('LIVRAISON', 560, 68, 900);
  g.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(0,0,0,${0.3 + rng() * 0.6})`; g.fillRect(rng() * 1024, rng() * 128, 1 + rng() * 5, 1 + rng() * 3); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// The painted bay: a white frame, a scooter drawn in its middle.
function bayTexture() {
  const c = makeCanvas(512, 196), g = c.getContext('2d'), rng = makeRng(126);
  g.strokeStyle = '#ffffff'; g.lineWidth = 14; g.strokeRect(10, 10, 492, 176);
  g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(200, 128); g.lineTo(300, 128); g.lineTo(318, 54); g.lineTo(334, 54); g.stroke();
  for (const cx of [204, 312]) { g.beginPath(); g.arc(cx, 140, 16, 0, Math.PI * 2); g.stroke(); }
  // Worn paint: specks where it is gone.
  g.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 700; k++) { g.fillStyle = `rgba(0,0,0,${0.3 + rng() * 0.6})`; g.fillRect(rng() * 512, rng() * 196, 1 + rng() * 4, 1 + rng() * 3); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildPublicKit(world, { square = [], street = [], statue, clear = () => false, guards = [] }) {
  const g = world.grid, rng = makeRng(1250);
  const panel = square.find((f) => f.kind === 'panel');
  // (the plates of the delivery bays: one per distinct hours)
  const saufs = [];
  for (const f of street) if (f.kind === 'delivery' && !saufs.some((h) => hoursText(h) === hoursText(f.h))) saufs.push(f.h || null);
  const atlas = drawAtlas(panel || {}, saufs);
  const rectUV = (geo, [x, y, w, h]) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / W, 1 - (y + (1 - uv.getY(i)) * h) / H);
    return geo;
  };
  const solid = (geo, k) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (k * 32 + 16) / W, 1 - 464 / H);
    return geo;
  };
  const box = (w, h, d, x, y, z, k) => solid(new THREE.BoxGeometry(w, h, d).translate(x, y, z), k);
  const cyl = (r, h, x, y, z, k, seg = 8) => solid(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z), k);
  const face = (w, h, x, y, z, rect) => rectUV(new THREE.PlaneGeometry(w, h), rect).translate(x, y, z);

  // Models, in their own frame: on the ground at the origin, the front to +z.
  const MODEL = {
    // The cabinet on its post, the post behind it.
    aed: () => [
      box(0.08, 1.12, 0.08, 0, 0.56, 0, ANTH), box(0.22, 0.02, 0.22, 0, 0.01, 0, ANTH),
      box(0.42, 0.56, 0.22, 0, 1.35, 0.15, GREEN), box(0.46, 0.03, 0.26, 0, 1.645, 0.16, GREEN),
      face(0.4, 0.54, 0, 1.35, 0.2605, R.aed),
    ],
    panel: () => [
      box(0.07, 1.8, 0.07, -0.56, 0.9, 0, ANTH), box(0.07, 1.8, 0.07, 0.56, 0.9, 0, ANTH),
      box(1.08, 0.78, 0.05, 0, 1.38, 0, ANTH), box(1.24, 0.04, 0.1, 0, 1.79, 0, ANTH),
      face(1.0, 0.7, 0, 1.38, 0.0255, R.panel),
    ],
    scooter: (body) => {
      const tilt = Math.atan2(0.12, 0.96);
      const stem = cyl(0.024, 1.0, 0, 0, 0, body).rotateX(-tilt).translate(0, 0.66, 0.36);
      const wheel = (z) => solid(new THREE.CylinderGeometry(0.105, 0.105, 0.05, 14).rotateZ(Math.PI / 2).translate(0, 0.105, z), RUBBER);
      return [
        box(0.16, 0.05, 0.64, 0, 0.14, -0.02, DECK), box(0.14, 0.06, 0.5, 0, 0.09, -0.02, body),
        box(0.14, 0.02, 0.22, 0, 0.23, -0.4, body), box(0.12, 0.2, 0.12, 0, 0.22, 0.42, body),
        wheel(0.42), wheel(-0.4), stem,
        cyl(0.016, 0.52, 0, 0, 0, ANTH, 6).rotateZ(Math.PI / 2).translate(0, 1.12, 0.3),
        box(0.12, 0.07, 0.1, 0, 1.08, 0.31, body),
        box(0.02, 0.02, 0.24, 0.07, 0.07, -0.12, ANTH),
      ];
    },
    // The no-parking sign on its galvanised post, its plate under it.
    sign: (plate) => [
      cyl(0.03, 2.7, 0, 1.35, 0, GALV, 8),
      rectUV(new THREE.CircleGeometry(0.325, 24), R.noPark).translate(0, 2.32, 0.035),
      solid(new THREE.CircleGeometry(0.325, 24).rotateY(Math.PI), GALV).translate(0, 2.32, 0.025),
      face(0.56, 0.175, 0, 1.92, 0.035, plate), box(0.56, 0.175, 0.012, 0, 1.92, 0.026, GALV),
    ],
    // A textile collection container: white steel on a plinth, the hopper's
    // flap in front, a green roof.
    textile: () => [
      box(1.22, 0.1, 0.98, 0, 0.05, 0, ANTH), box(1.2, 1.72, 0.96, 0, 0.96, 0, OFFWHITE),
      box(1.28, 0.08, 1.04, 0, 1.86, 0, GREEN), box(1.0, 0.06, 0.9, 0, 1.93, -0.02, GREEN),
      box(0.72, 0.36, 0.14, 0, 1.38, 0.53, ANTH), box(0.6, 0.06, 0.18, 0, 1.6, 0.54, GALV),
      face(1.02, 0.64, 0, 0.78, 0.481, R.textile),
    ],
    // A defibrillator's cabinet on a building's front, its back on the wall.
    aedWall: () => [
      box(0.42, 0.56, 0.2, 0, 1.35, 0.1, GREEN), box(0.46, 0.03, 0.24, 0, 1.645, 0.11, GREEN),
      face(0.4, 0.54, 0, 1.35, 0.2005, R.aed),
    ],
    // A post box: the yellow box with its rounded hood, on its foot or on a
    // wall (back at z 0).
    postbox: (wall) => {
      const y0 = wall ? 0.95 : 0.72, zc = wall ? 0.17 : 0;
      const out = [
        box(0.42, 0.5, 0.32, 0, y0 + 0.25, zc, YELLOW),
        solid(new THREE.CylinderGeometry(0.16, 0.16, 0.44, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, y0 + 0.5, zc), YELLOW),
        box(0.36, 0.03, 0.06, 0, y0 + 0.46, zc + 0.18, YELLOW),
        face(0.38, 0.443, 0, y0 + 0.24, zc + 0.1605, R.post),
      ];
      if (!wall) out.push(box(0.12, y0, 0.12, 0, y0 / 2, 0, ANTH), box(0.26, 0.03, 0.22, 0, 0.015, 0, ANTH));
      return out;
    },
    // A post of the motorbike bay, its ring to lock a wheel to.
    motopost: () => [
      cyl(0.045, 0.62, 0, 0.31, 0, ANTH, 8),
      solid(new THREE.TorusGeometry(0.09, 0.018, 4, 12).translate(0, 0.7, 0), ANTH),
    ],
    // A young tree's guard: six round bars about the trunk, held by three
    // rings, 1.8 m high.
    guard: () => {
      const r = 0.38, out = [];
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        out.push(cyl(0.014, 1.8, Math.sin(a) * r, 0.9, Math.cos(a) * r, ANTH, 5));
      }
      for (const y of [0.25, 1.0, 1.76]) out.push(solid(new THREE.TorusGeometry(r, 0.016, 3, 14).rotateX(Math.PI / 2).translate(0, y, 0), ANTH));
      return out;
    },
  };

  const parts = [], bays = [], solids = [], placed = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const place = (geos, x, z, ry, roll = 0, kind = '') => {
    if (kind) placed.push({ kind, x, z, ry });
    m.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(e.set(0, ry, roll, 'YXZ')), one);
    for (const geo of geos) parts.push(geo.applyMatrix4(m));
  };
  const ground = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
  const near = (list, x, z, r) => (list || []).some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < r * r);
  // A free spot by (x, z) on the open ground of the square.
  const freeSpot = (x, z) => {
    for (let r = 0; r <= 6; r += 0.5) {
      for (let a = 0; a < (r ? 12 : 1); a++) {
        const px = x + r * Math.sin((a * Math.PI) / 6), pz = z + r * Math.cos((a * Math.PI) / 6);
        if (!ground(px, pz) || clear(px, pz, 0.7)) continue;
        if (near(world.trees, px, pz, 1.4) || near(world.lamps, px, pz, 1) || near(world.benches, px, pz, 1.3)) continue;
        return { x: px, z: pz };
      }
    }
    return null;
  };
  const block = (x, z) => { if (ground(x, z)) { g.set(g.ix(x), g.iz(z), T.OBST); solids.push({ x, z }); } };

  // In the square: the defibrillators on their posts, facing the statue;
  // the panel by the pavilion, its reader turned to the statue.
  for (const f of square) {
    const p = freeSpot(f.x, f.z);
    if (!p) continue;
    if (f.kind === 'aed') {
      place(MODEL.aed(), p.x, p.z, Math.atan2(statue.x - p.x, statue.z - p.z), 0, 'aed');
      block(p.x, p.z);
    } else if (f.kind === 'panel') {
      // (turned as near that way as leaves room to read it)
      const a0 = Math.atan2(p.x - statue.x, p.z - statue.z);
      const room = (a) => [1.2, 2.4].every((d) => ground(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d) && !clear(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d, 0.3));
      const ry = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.6, -2.6, Math.PI].map((d) => a0 + d).find(room);
      place(MODEL.panel(), p.x, p.z, ry ?? a0, 0, 'panel');
      block(p.x, p.z);
    }
  }
  // By the streets (bellecourStreet.js put them by their kerb, +z to the
  // road): a cabinet on its post, the bays and their scooters.
  for (const f of street) {
    if (f.kind === 'aed') {
      place(f.wall ? MODEL.aedWall() : MODEL.aed(), f.x, f.z, f.ry, 0, 'aed');
      if (!f.wall) block(f.x, f.z);
    } else if (f.kind === 'postbox') {
      place(MODEL.postbox(!!f.wall), f.x, f.z, f.ry, 0, 'postbox');
      if (!f.wall) block(f.x, f.z);
    } else if (f.kind === 'scooters') {
      bays.push(f);
      placed.push({ kind: 'scooters', x: f.x, z: f.z, ry: f.ry });
      const tx = Math.cos(f.ry), tz = -Math.sin(f.ry);
      const slots = [-1.2, -0.6, 0, 0.6, 1.2].filter(() => rng() < 0.55);
      for (const o of slots) {
        const x = f.x + tx * o + Math.sin(f.ry) * (rng() - 0.5) * 0.15, z = f.z + tz * o + Math.cos(f.ry) * (rng() - 0.5) * 0.15;
        place(MODEL.scooter(rng() < 0.5 ? BLUEGREY : OFFWHITE), x, z, f.ry + (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.2, 0.09);
        block(x, z);
      }
    }
  }

  // The guards round the young trees.
  for (const t of guards) place(MODEL.guard(), t.x, t.z, rng() * Math.PI, 0, 'guard');
  // The delivery bays (bellecourStreet.js put them in the parking strip,
  // +z to the road, the length along x): yellow broken lines round them,
  // LIVRAISON across, the sign at the downstream end behind the kerb; the
  // textile container; the posts of the motorbike bay.
  const yellow = [];
  world.deliveryBays = [];
  // (u0, u1: the span of the texture across the piece; none: the solid
  // yellow)
  const paint = (w, h, cx, cz, f, u0, u1) => {
    const geo = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
    const a = geo.attributes.uv;
    for (let i = 0; i < a.count; i++) a.setXY(i, u0 === undefined ? 0.04 : u0 + a.getX(i) * (u1 - u0), u0 === undefined ? 0.5 : a.getY(i));
    m.compose(new THREE.Vector3(f.x, 0.015, f.z), q.setFromEuler(e.set(0, f.ry, 0)), one);
    yellow.push(geo.translate(cx, 0, cz).applyMatrix4(m));
  };
  for (const f of street) {
    if (f.kind === 'delivery') {
      const L = f.l || 10, W = 2.0;
      for (let a = -L / 2; a < L / 2 - 0.01; a += 1) paint(Math.min(0.5, L / 2 - a), 0.12, a + 0.25, W / 2, f);
      for (const a of [-L / 2, L / 2]) for (let b = -W / 2 + 0.25; b < W / 2; b += 1) paint(0.12, 0.5, a, b, f);
      paint(Math.min(L - 2, 5.6), 0.7, 0, 0.05, f, 96 / 1024, 1);
      // (one plate per distinct hours, as many as the atlas holds: past
      // them, no sign rather than a wrong one)
      const plate = R.sauf[saufs.findIndex((h) => hoursText(h) === hoursText(f.h))];
      // (the sign behind the kerb at the far end, facing the drivers
      // coming: f.down the way they drive, f.back from the bay to the kerb)
      const sx = f.x + f.down.x * (L / 2 - 0.3) + f.back.x * (f.kerb + 0.45), sz = f.z + f.down.z * (L / 2 - 0.3) + f.back.z * (f.kerb + 0.45);
      if (f.sign !== false && plate) {
        place(MODEL.sign(plate), sx, sz, Math.atan2(-f.down.x, -f.down.z), 0, 'sign');
        block(sx, sz);
      }
      world.deliveryBays.push({ x: f.x, z: f.z, ry: f.ry, l: L, h: f.h || null });
      placed.push({ kind: 'delivery', x: f.x, z: f.z, ry: f.ry });
    } else if (f.kind === 'textile') {
      place(MODEL.textile(), f.x, f.z, f.ry, 0, 'textile');
      block(f.x, f.z);
      for (const o of [-0.45, 0.45]) block(f.x + Math.cos(f.ry) * o, f.z - Math.sin(f.ry) * o);
    } else if (f.kind === 'motoposts') {
      const n = f.c || 2;
      for (let k = 0; k < n; k++) {
        const o = (k - (n - 1) / 2) * 1.3;
        place(MODEL.motopost(), f.x + Math.cos(f.ry) * o, f.z - Math.sin(f.ry) * o, f.ry + Math.PI / 2, 0, 'motopost');
      }
    }
  }

  const meshes = [];
  if (parts.length) {
    const mat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, metalness: 0.2 });
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    world.scene.add(mesh);
    meshes.push(mesh);
  }
  if (yellow.length) {
    const mat = new THREE.MeshStandardMaterial({ map: deliveryTexture(), roughness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(mergeGeometries(yellow), mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = -1;
    mesh.userData.noAO = true;
    world.scene.add(mesh);
    meshes.push(mesh);
  }
  if (bays.length) {
    const geos = bays.map((f) => new THREE.PlaneGeometry(3.4, 1.3).rotateX(-Math.PI / 2).rotateY(f.ry).translate(f.x, 0.014, f.z));
    const mat = new THREE.MeshStandardMaterial({ map: bayTexture(), color: 0xdcdcd6, roughness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = -1;
    mesh.userData.noAO = true;
    world.scene.add(mesh);
    meshes.push(mesh);
  }
  return { meshes, solids, placed };
}
