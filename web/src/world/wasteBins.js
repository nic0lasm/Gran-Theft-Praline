// The street bins of Lyon's waste collection (tools/city/web_collecte.py,
// wasteBins.json, Métropole de Lyon): the « bornes à compost » for food
// waste, one module a record, a dark brown steel box under its grey gabled
// lid, « ICI les déchets alimentaires se récupèrent pour faire du compost »
// on its front; and the glass silos, anthracite bells with the green round
// opening. On the pavement or in a car's place along the kerb, their opening
// towards the passers-by (streetFurniture.js stands them, world.js
// planSliceStreet hands them over).
//
// ?sanscollecte: none of them, the slice's former glass silos instead (a
// comparison).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import data from './wasteBins.json';

export const WASTE_OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sanscollecte');
const TURN = Math.PI * 2;

// Each kind's module: width along the kerb, depth, height of the body (m).
export const BIN_SIZE = { compost: { w: 0.86, d: 0.74, h: 1.24 }, silo: { w: 1.28, d: 1.16, h: 1.6 } };

// [{ kind ('compost' or 'silo'), x, z, ry (the way the opening faces), road
// (in the parking lane) }]
export function wasteBins() {
  if (WASTE_OFF) return [];
  const out = [];
  for (const [kind, list] of [['compost', data.compost], ['silo', data.glass]]) {
    for (const [x, z, h, road] of list || []) out.push({ kind, x: x / 100, z: z / 100, ry: (h / 256) * TURN, road: !!road });
  }
  return out;
}

// ---- The atlas: both kinds' faces on one canvas ---------------------------
// (1024 x 640 px; the rects in pixels, [x0, y0, x1, y1])
const AW = 1024, AH = 640;
const R = {
  compostFront: [0, 0, 368, 512],
  compostSide: [372, 0, 692, 512],
  siloFront: [696, 0, 1024, 364],
  siloSide: [696, 368, 1024, 512],
  // (plain patches)
  brown: [8, 528, 56, 576], lid: [72, 528, 120, 576], dark: [136, 528, 184, 576], anthracite: [200, 528, 248, 576], grey: [264, 528, 312, 576],
};

function rr(g, x, y, w, h, q) {
  g.beginPath(); g.moveTo(x + q, y); g.arcTo(x + w, y, x + w, y + h, q); g.arcTo(x + w, y + h, x, y + h, q); g.arcTo(x, y + h, x, y, q); g.arcTo(x, y, x + w, y, q); g.closePath();
}

function drawAtlas(g) {
  const BROWN = '#3a2920', KRAFT = '#b98b5c', CREAM = '#f1e9da';
  const rng = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const noise = (x0, y0, x1, y1, a) => {
    for (let k = 0; k < (x1 - x0) * (y1 - y0) / 40; k++) {
      g.fillStyle = `rgba(${rng() < 0.5 ? '255,255,255' : '0,0,0'},${a * rng()})`;
      g.fillRect(x0 + rng() * (x1 - x0), y0 + rng() * (y1 - y0), 1 + rng() * 2, 1 + rng() * 2);
    }
  };
  // Plain patches.
  const patch = (r, c) => { g.fillStyle = c; g.fillRect(r[0] - 6, r[1] - 6, r[2] - r[0] + 12, r[3] - r[1] + 12); };
  patch(R.brown, BROWN); patch(R.lid, '#bfc1bd'); patch(R.dark, '#1f1d1b'); patch(R.anthracite, '#4d5356'); patch(R.grey, '#8d9192');

  // The compost module's front: the brown steel, the Métropole's words at
  // the top, ICI and the sentence in white, line drawings of peelings and
  // leaves, the kraft panel along the foot.
  {
    const [x0, y0, x1, y1] = R.compostFront, w = x1 - x0, h = y1 - y0;
    g.fillStyle = BROWN; g.fillRect(x0, y0, w, h);
    noise(x0, y0, x1, y1, 0.08);
    // (the door's seam and its hinge side)
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 3; g.strokeRect(x0 + 10, y0 + 8, w - 20, h - 22);
    // (the Métropole's name, small, on a white tab)
    g.fillStyle = CREAM; g.fillRect(x0 + 22, y0 + 26, 132, 40);
    g.fillStyle = '#2b2b2b'; g.font = "bold 15px 'Helvetica Neue', Arial, sans-serif"; g.textBaseline = 'top';
    g.fillText('MÉTROPOLE', x0 + 30, y0 + 30); g.font = "12px 'Helvetica Neue', Arial, sans-serif"; g.fillText('GRAND LYON', x0 + 30, y0 + 48);
    // (the line drawings: an apple core, a peel, a leaf, a coffee cup)
    g.strokeStyle = '#e8b27a'; g.lineWidth = 4; g.lineCap = 'round';
    const apple = (x, y, s) => { g.beginPath(); g.ellipse(x, y, 10 * s, 18 * s, 0, 0, TURN); g.stroke(); g.beginPath(); g.moveTo(x, y - 18 * s); g.lineTo(x + 3 * s, y - 28 * s); g.stroke(); };
    const leaf = (x, y, s, a) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.ellipse(0, 0, 22 * s, 9 * s, 0, 0, TURN); g.moveTo(-22 * s, 0); g.lineTo(22 * s, 0); g.stroke(); g.restore(); };
    const peel = (x, y, s) => { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 18 * s, y - 30 * s, x + 4 * s, y - 50 * s); g.moveTo(x, y); g.quadraticCurveTo(x - 20 * s, y - 24 * s, x - 14 * s, y - 44 * s); g.stroke(); };
    apple(x0 + 300, y0 + 60, 1.1); leaf(x0 + 250, y0 + 95, 1, -0.5); peel(x0 + 60, y0 + 400, 1); leaf(x0 + 300, y0 + 385, 1.2, 0.6);
    g.strokeStyle = '#9fc46f'; leaf(x0 + 120, y0 + 100, 0.9, 0.3); apple(x0 + 320, y0 + 300, 0.8);
    // (ICI and the sentence)
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = "bold 92px 'Helvetica Neue', Arial, sans-serif"; g.fillText('ICI', x0 + w / 2, y0 + 190);
    g.font = "bold 27px 'Helvetica Neue', Arial, sans-serif";
    ['les déchets', 'alimentaires', 'se récupèrent', 'pour faire du', 'compost'].forEach((l, k) => g.fillText(l, x0 + w / 2, y0 + 232 + k * 31));
    g.textAlign = 'left';
    // (the kraft panel, its drawings in darker ink)
    g.fillStyle = KRAFT; g.fillRect(x0 + 10, y0 + h - 118, w - 20, 104);
    noise(x0 + 10, y0 + h - 118, x1 - 10, y1 - 14, 0.12);
    g.strokeStyle = '#6b4a2c'; g.lineWidth = 3;
    for (let k = 0; k < 5; k++) leaf(x0 + 50 + k * 66, y0 + h - 66 + (k % 2) * 14, 0.8, k * 0.9);
    // (a sticker or two, a tag)
    g.fillStyle = '#f2f2f2'; g.fillRect(x0 + 238, y0 + 26, 96, 30);
    g.fillStyle = '#3a2920'; g.font = "10px Arial, sans-serif"; g.fillText('Collecte 2x / sem.', x0 + 243, y0 + 45);
    g.strokeStyle = 'rgba(235,235,235,0.55)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x0 + 40, y0 + 120); g.bezierCurveTo(x0 + 70, y0 + 90, x0 + 90, y0 + 150, x0 + 130, y0 + 112); g.stroke();
  }
  // Its sides: the brown steel, the pictogram of a food bin.
  {
    const [x0, y0, x1, y1] = R.compostSide, w = x1 - x0, h = y1 - y0;
    g.fillStyle = BROWN; g.fillRect(x0, y0, w, h);
    noise(x0, y0, x1, y1, 0.08);
    g.fillStyle = CREAM; rr(g, x0 + w / 2 - 50, y0 + 120, 100, 120, 12); g.fill();
    g.fillStyle = '#7a5134'; g.fillRect(x0 + w / 2 - 26, y0 + 150, 52, 64); g.fillRect(x0 + w / 2 - 32, y0 + 140, 64, 12);
    g.fillStyle = KRAFT; g.fillRect(x0 + 10, y0 + h - 118, w - 20, 104);
    noise(x0 + 10, y0 + h - 118, x1 - 10, y1 - 14, 0.12);
  }
  // The glass silo's front: the moulded anthracite, the green insert with
  // the round opening, the white sticker of what goes in under it, a red
  // sticker, the ribs.
  {
    const [x0, y0, x1, y1] = R.siloFront, w = x1 - x0, h = y1 - y0;
    g.fillStyle = '#4d5356'; g.fillRect(x0, y0, w, h);
    noise(x0, y0, x1, y1, 0.07);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3;
    for (const y of [0.78, 0.86]) { g.beginPath(); g.moveTo(x0 + 6, y0 + h * y); g.lineTo(x1 - 6, y0 + h * y); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,0.10)';
    for (const y of [0.79, 0.87]) { g.beginPath(); g.moveTo(x0 + 6, y0 + h * y); g.lineTo(x1 - 6, y0 + h * y); g.stroke(); }
    const cx = x0 + w / 2;
    g.fillStyle = '#8e9496'; rr(g, cx - 44, y0 + 48, 88, 180, 24); g.fill();
    g.fillStyle = '#2f9b45'; rr(g, cx - 38, y0 + 54, 76, 168, 20); g.fill();
    g.fillStyle = '#111'; g.beginPath(); g.arc(cx, y0 + 98, 26, 0, TURN); g.fill();
    g.strokeStyle = '#1f6f30'; g.lineWidth = 4; g.beginPath(); g.arc(cx, y0 + 98, 28, 0, TURN); g.stroke();
    g.fillStyle = '#f2f2ee'; g.fillRect(cx - 30, y0 + 140, 60, 70);
    g.fillStyle = '#2f9b45';
    for (let k = 0; k < 3; k++) { const bx = cx - 22 + k * 16; g.fillRect(bx, y0 + 160, 10, 24); g.fillRect(bx + 3, y0 + 150, 4, 12); }
    g.fillStyle = '#222'; g.font = "bold 11px Arial, sans-serif"; g.textAlign = 'center'; g.fillText('VERRE', cx, y0 + 202); g.textAlign = 'left';
    g.fillStyle = '#c62828'; g.beginPath(); g.arc(cx + 66, y0 + 70, 13, 0, TURN); g.fill();
    g.fillStyle = '#fff'; g.fillRect(cx + 58, y0 + 67, 16, 6);
    // (tags)
    g.strokeStyle = 'rgba(220,220,220,0.4)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x0 + 30, y0 + 250); g.bezierCurveTo(x0 + 60, y0 + 220, x0 + 80, y0 + 290, x0 + 120, y0 + 248); g.lineTo(x0 + 150, y0 + 268); g.stroke();
  }
  {
    const [x0, y0, x1, y1] = R.siloSide;
    g.fillStyle = '#4d5356'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    noise(x0, y0, x1, y1, 0.07);
  }
}

let atlas = null;
function atlasTex() {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = AW; c.height = AH;
  drawAtlas(c.getContext('2d'));
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  return atlas;
}

// UVs into the atlas by the side a face looks to (its normal): the front
// (+z) and back the face rect, the ends the side rect, the top and bottom
// the top rect (each spread over the part's own box).
function mapUV(geo, front, side, top = side) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeBoundingBox();
  const b = g.boundingBox, pos = g.attributes.position, nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  const at = (r, s, t) => [(r[0] + (r[2] - r[0]) * s) / AW, 1 - (r[3] - (r[3] - r[1]) * t) / AH];
  const span = (v, a, c) => (c - a > 1e-6 ? (v - a) / (c - a) : 0.5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
    let u;
    if (Math.abs(ny) > Math.max(Math.abs(nx), Math.abs(nz))) u = at(top, span(x, b.min.x, b.max.x), span(z, b.min.z, b.max.z));
    else if (Math.abs(nz) >= Math.abs(nx)) { const s = span(x, b.min.x, b.max.x); u = at(front, nz > 0 ? s : 1 - s, span(y, b.min.y, b.max.y)); }
    else { const s = span(z, b.min.z, b.max.z); u = at(side, nx > 0 ? 1 - s : s, span(y, b.min.y, b.max.y)); }
    uv[i * 2] = u[0]; uv[i * 2 + 1] = u[1];
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
const moved = (geo, x, y, z) => { geo.translate(x, y, z); return geo; };

// The meshes' geometries, +z the opening's side, standing on y = 0: { geo,
// far } each, and the atlas material they share.
export function wasteBinGeometries() {
  // The compost module: a dark plinth, the body, the gabled lid
  // overhanging a little (its ridge along the width).
  const C = BIN_SIZE.compost;
  const lidShape = new THREE.Shape();
  const ld = C.d / 2 + 0.03;
  lidShape.moveTo(-ld, 0); lidShape.lineTo(ld, 0); lidShape.lineTo(ld, 0.04); lidShape.lineTo(0, 0.19); lidShape.lineTo(-ld, 0.04); lidShape.closePath();
  const lid = new THREE.ExtrudeGeometry(lidShape, { depth: C.w + 0.04, bevelEnabled: false });
  // (the shape drawn in x-y, extruded along z: turned so that it runs along x)
  lid.rotateY(Math.PI / 2); lid.translate(-(C.w + 0.04) / 2, C.h, 0);
  const compost = mergeGeometries([
    mapUV(moved(new THREE.BoxGeometry(C.w - 0.06, 0.05, C.d - 0.06), 0, 0.025, 0), R.dark, R.dark),
    mapUV(moved(new THREE.BoxGeometry(C.w, C.h - 0.05, C.d), 0, 0.05 + (C.h - 0.05) / 2, 0), R.compostFront, R.compostSide, R.brown),
    mapUV(lid, R.lid, R.lid, R.lid),
  ]);
  compost.userData.far = mergeGeometries([
    mapUV(moved(new THREE.BoxGeometry(C.w, C.h, C.d), 0, C.h / 2, 0), R.compostFront, R.brown, R.brown),
    mapUV(moved(new THREE.BoxGeometry(C.w + 0.04, 0.12, C.d + 0.06), 0, C.h + 0.06, 0), R.lid, R.lid, R.lid),
  ]);
  // The glass silo: the rounded bell, its rounded top a little narrower,
  // the lifting knob of the crane's hook.
  const S = BIN_SIZE.silo, bodyH = S.h - 0.2;
  const silo = mergeGeometries([
    mapUV(moved(new RoundedBoxGeometry(S.w, bodyH, S.d, 2, 0.13), 0, bodyH / 2, 0), R.siloFront, R.siloSide, R.anthracite),
    mapUV(moved(new RoundedBoxGeometry(S.w - 0.14, 0.26, S.d - 0.14, 2, 0.11), 0, bodyH + 0.07, 0), R.anthracite, R.anthracite, R.anthracite),
    mapUV(moved(new THREE.CylinderGeometry(0.06, 0.08, 0.14, 8), 0, S.h - 0.02, 0), R.grey, R.grey, R.grey),
    mapUV(moved(new THREE.SphereGeometry(0.1, 8, 4, 0, TURN, 0, Math.PI / 2), 0, S.h + 0.05, 0), R.grey, R.grey, R.grey),
  ]);
  silo.userData.far = mergeGeometries([
    mapUV(moved(new THREE.BoxGeometry(S.w, bodyH, S.d), 0, bodyH / 2, 0), R.siloFront, R.siloSide, R.anthracite),
    mapUV(moved(new THREE.BoxGeometry(S.w - 0.14, 0.2, S.d - 0.14), 0, bodyH + 0.1, 0), R.anthracite, R.anthracite, R.anthracite),
  ]);
  const material = new THREE.MeshStandardMaterial({ map: atlasTex(), roughness: 0.72, metalness: 0.15 });
  return { compost, silo, material };
}
