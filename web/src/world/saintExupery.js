// The monument to Antoine de Saint-Exupéry on place Bellecour (Christiane
// Guillaubey, inaugurated on 29 June 2000, the centenary of his birth): a
// column of white marble more than 5 m high (7 tonnes), and on top, in
// copper, the writer and the Little Prince, both seated. Three sentences of
// his on the base, the last page of "Le Petit Prince" on the socle.
//
// The figures are sculpted with sculpt.js in life size; the column and its
// socle share the Louis XIV pedestal's marble (louisXIV.js).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cone, ell, carve, sculpt } from './sculpt.js';
import { marbleMap } from './louisXIV.js';

// Turn a figure's primitives about y and move them.
function place(prims, ang, dx, dy, dz) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const tp = ([x, y, z]) => [x * c + z * s + dx, y + dy, -x * s + z * c + dz];
  return prims.map((p) => (p.t === 0 ? { ...p, a: tp(p.a), b: tp(p.b) } : { ...p, c: tp(p.c), rot: [p.rot ? p.rot[0] : 0, (p.rot ? p.rot[1] : 0) + ang, p.rot ? p.rot[2] : 0] }));
}

// Saint-Exupéry, seated on the edge, legs hanging, forearms on his thighs:
// the flying jacket, the scarf. Local: y = 0 on the column top, facing +z.
function writer() {
  const P = [], sym = (f) => { f(1); f(-1); };
  P.push(ell([0, 0.12, 0.0], [0.19, 0.13, 0.17], 0.05)); // seat
  sym((s) => {
    P.push(cone([s * 0.1, 0.12, 0.04], [s * 0.12, 0.12, 0.44], 0.105, 0.075, 0.05)); // thigh
    P.push(ell([s * 0.12, 0.11, 0.46], [0.065, 0.065, 0.065], 0.03)); // knee
    P.push(cone([s * 0.12, 0.1, 0.47], [s * 0.125, -0.32, 0.5], 0.06, 0.045, 0.04)); // shin
    P.push(ell([s * 0.122, -0.08, 0.455], [0.052, 0.11, 0.055], 0.04)); // calf
    P.push(cone([s * 0.125, -0.33, 0.5], [s * 0.13, -0.37, 0.63], 0.045, 0.036, 0.03)); // shoe
  });
  P.push(cone([0, 0.16, -0.02], [0, 0.55, 0.02], 0.16, 0.17, 0.06)); // torso, leaning in
  P.push(ell([0, 0.36, 0.02], [0.23, 0.22, 0.16], 0.06)); // the jacket's bulk
  P.push(ell([0, 0.49, 0.06], [0.2, 0.16, 0.13], 0.05)); // chest
  sym((s) => P.push(ell([s * 0.19, 0.6, 0.02], [0.085, 0.075, 0.085], 0.04))); // shoulders
  P.push(cone([0, 0.62, 0.03], [0, 0.73, 0.06], 0.065, 0.055, 0.03)); // neck
  P.push(ell([0, 0.66, 0.07], [0.11, 0.045, 0.1], 0.03)); // scarf round it
  P.push(ell([0.05, 0.56, 0.14], [0.055, 0.11, 0.04], 0.03, [0.2, 0, 0.15])); // its end
  P.push(ell([0, 0.81, 0.08], [0.088, 0.112, 0.1], 0.03)); // head
  P.push(ell([0, 0.8, 0.178], [0.02, 0.034, 0.025], 0.015)); // nose
  P.push(ell([0, 0.86, 0.05], [0.094, 0.075, 0.1], 0.03)); // hair
  P.push(ell([0, 0.835, 0.163], [0.07, 0.018, 0.022], 0.015)); // brow
  P.push(ell([0, 0.745, 0.15], [0.038, 0.026, 0.032], 0.015)); // chin
  sym((s) => P.push(carve(ell([s * 0.033, 0.814, 0.178], [0.018, 0.012, 0.014], 0.008)))); // eyes
  P.push(carve(ell([0, 0.767, 0.178], [0.026, 0.006, 0.012], 0.006))); // mouth
  P.push(ell([0, 0.655, 0.02], [0.16, 0.06, 0.13], 0.03)); // the jacket's fur collar
  P.push(ell([0, 0.24, 0.03], [0.205, 0.035, 0.175], 0.02)); // belt
  sym((s) => P.push(ell([s * 0.088, 0.8, 0.07], [0.018, 0.035, 0.022], 0.012))); // ears
  sym((s) => {
    P.push(cone([s * 0.2, 0.58, 0.02], [s * 0.23, 0.36, 0.2], 0.06, 0.048, 0.04)); // upper arm
    P.push(cone([s * 0.23, 0.36, 0.2], [s * 0.15, 0.2, 0.4], 0.048, 0.04, 0.03)); // forearm
    P.push(ell([s * 0.14, 0.18, 0.43], [0.038, 0.03, 0.05], 0.02)); // hand
  });
  return P;
}

// The Little Prince, seated beside him at the edge, his long scarf flying.
function prince() {
  const P = [], sym = (f) => { f(1); f(-1); };
  P.push(ell([0, 0.1, 0], [0.12, 0.09, 0.11], 0.04)); // seat
  P.push(cone([0, 0.1, -0.01], [0, 0.34, 0.0], 0.1, 0.085, 0.05)); // body
  P.push(ell([0, 0.12, 0.01], [0.15, 0.08, 0.13], 0.04)); // the coat's skirt
  sym((s) => {
    P.push(cone([s * 0.05, 0.08, 0.03], [s * 0.06, 0.07, 0.24], 0.055, 0.042, 0.03)); // thigh
    P.push(cone([s * 0.06, 0.07, 0.25], [s * 0.065, -0.17, 0.28], 0.038, 0.03, 0.03)); // shin
    P.push(cone([s * 0.065, -0.18, 0.28], [s * 0.07, -0.2, 0.36], 0.032, 0.026, 0.02)); // boot
    P.push(cone([s * 0.1, 0.32, 0.0], [s * 0.11, 0.17, 0.12], 0.035, 0.03, 0.03)); // arm
    P.push(ell([s * 0.1, 0.12, 0.17], [0.028, 0.022, 0.034], 0.015)); // hand
  });
  P.push(cone([0, 0.36, 0.0], [0, 0.42, 0.01], 0.04, 0.036, 0.02)); // neck
  P.push(ell([0, 0.5, 0.02], [0.085, 0.095, 0.085], 0.03)); // head, a child's
  P.push(ell([0, 0.49, 0.105], [0.012, 0.02, 0.014], 0.01)); // nose
  sym((s) => P.push(carve(ell([s * 0.028, 0.51, 0.1], [0.013, 0.01, 0.01], 0.006)))); // eyes
  for (let i = 0; i < 7; i++) { // the tousled hair
    const a = (i / 7) * Math.PI * 2;
    P.push(ell([Math.cos(a) * 0.05, 0.58, 0.01 + Math.sin(a) * 0.05], [0.025, 0.04, 0.025], 0.02, [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5]));
  }
  // The scarf: round the neck, then streaming back and to one side.
  P.push(ell([0, 0.39, 0.02], [0.065, 0.03, 0.06], 0.02));
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    P.push(ell([0.04 + t * 0.32, 0.4 + t * 0.06 + Math.sin(t * 6) * 0.025, -0.06 - t * 0.12], [0.06, 0.012, 0.045], 0.02, [0, -0.5, Math.sin(t * 6) * 0.3]));
  }
  return P;
}

// Copper after a quarter of a century out of doors: brown, with a green
// bloom where the rain sits and runs, darker in the folds. Linear colours.
function copper(p, n, open) {
  const up = Math.max(0, n.y);
  const h = Math.sin(p.x * 41.3 + p.z * 17.1) * Math.sin(p.y * 29.7 - p.x * 9.1);
  const g = Math.max(0, Math.min(1, up * up * open * 0.9 + h * 0.12)) * 0.85;
  const k = 1 - (1 - Math.min(1, open * 1.3)) * 0.6;
  return [(0.095 * (1 - g) + 0.085 * g) * k, (0.055 * (1 - g) + 0.15 * g) * k, (0.033 * (1 - g) + 0.11 * g) * k];
}

let FIG = null;
export function buildSaintExFigures() {
  if (!FIG) {
    FIG = sculpt([...place(writer(), 0, 0, 0, 0.18), ...place(prince(), -1.0, -0.42, 0, -0.05)], { cell: 0.018, paint: copper, open: 0.06 });
  }
  const m = new THREE.Mesh(FIG, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.55 }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

// Engraved inscriptions: dark letters cut in the marble, as decals.
function engraved(lines, w, h, size, page = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (page) {
    // The book's last page: lines of small type, too small to read from
    // the ground, and the little drawing of the desert above them.
    x.lineWidth = 3; x.strokeStyle = '#fff';
    x.beginPath(); x.moveTo(w * 0.3, h * 0.2); x.quadraticCurveTo(w * 0.5, h * 0.08, w * 0.7, h * 0.2); x.stroke();
    x.beginPath(); x.arc(w * 0.5, h * 0.1, 5, 0, Math.PI * 2); x.fill();
    let seed = 77;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = h * 0.3; y < h * 0.95; y += size * 1.6) {
      let px = w * 0.08;
      const end = w * (y > h * 0.88 ? 0.5 : 0.92);
      while (px < end) {
        const ww = size * (1 + r() * 4);
        x.fillRect(px, y, Math.min(ww, end - px), size * 0.55);
        px += ww + size * 0.6;
      }
    }
  } else {
    x.font = `italic ${size}px Georgia, "Times New Roman", serif`;
    lines.forEach((l, i) => x.fillText(l, w / 2, (h / (lines.length + 1)) * (i + 1)));
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ color: 0x5f5d58, roughness: 0.8, alphaMap: t, alphaTest: 0.5 });
}

export const COLUMN_TOP = 5.44;

// The column on its socle, the figures on top; facing +z. Returns a group.
export function buildSaintExupery() {
  const grp = new THREE.Group();
  const map = marbleMap();
  const marble = new THREE.MeshStandardMaterial({ map, roughness: 0.5 });
  const geos = [];
  const box = (w, h, d, y) => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.translate(0, y + h / 2, 0);
    const P = b.attributes.position, N = b.attributes.normal, uv = b.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      const ax = Math.abs(N.getX(i)) > 0.5, ay = Math.abs(N.getY(i)) > 0.5;
      uv.setXY(i, (ax ? P.getZ(i) : P.getX(i)) / 3.2 + 0.2, (ay ? P.getZ(i) : P.getY(i)) / 3.2);
    }
    geos.push(b);
  };
  box(2.2, 0.15, 2.2, 0); // the step
  box(1.62, 0.1, 1.62, 0.15); // the socle's plinth
  box(1.5, 0.95, 1.5, 0.25); // the socle
  box(1.62, 0.08, 1.62, 1.2); // its capping
  // The column: torus base, a gently tapering shaft, astragal, round abacus.
  const prof = [[0, 1.28], [0.56, 1.28], [0.56, 1.32]];
  for (let i = 1; i <= 6; i++) { const a = (i / 6) * Math.PI; prof.push([0.47 + Math.sin(a) * 0.07, 1.32 + (1 - Math.cos(a)) * 0.065]); }
  prof.push([0.42, 1.45], [0.37, 5.22], [0.42, 5.24], [0.42, 5.3], [0.37, 5.32], [0.6, 5.32], [0.6, COLUMN_TOP], [0, COLUMN_TOP]);
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const uv = lathe.attributes.uv, P = lathe.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.8, P.getY(i) / 3.2);
  geos.push(lathe.toNonIndexed());
  const m = new THREE.Mesh(mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g))), marble);
  m.castShadow = m.receiveShadow = true;
  grp.add(m);
  // The inscriptions: the last page of the book on the front of the socle,
  // a sentence of his on each other face (the order is a guess).
  const faces = [
    [engraved(null, 512, 512, 9, true), 0.95, 0.95],
    [engraved(['« On ne voit bien qu\'avec le cœur,', 'l\'essentiel est invisible pour les yeux. »'], 1024, 256, 40), 1.35, 0.34],
    [engraved(['« J\'aurai l\'air d\'être mort', 'et ce ne sera pas vrai. »'], 1024, 256, 46), 1.35, 0.34],
    [engraved(['« Une étoile luisait', 'et déjà je la contemplais. »'], 1024, 256, 46), 1.35, 0.34],
  ];
  faces.forEach(([mat, w, h], i) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    const a = (i * Math.PI) / 2;
    p.position.set(Math.sin(a) * 0.752, 0.73, Math.cos(a) * 0.752);
    p.rotation.y = a;
    grp.add(p);
  });
  const fig = buildSaintExFigures();
  fig.position.y = COLUMN_TOP;
  grp.add(fig);
  return grp;
}
