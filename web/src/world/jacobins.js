// The Fontaine des Jacobins (place des Jacobins, Lyon 2e): architect
// Gaspard André, water first ran on 14 July 1885, the round basin added in
// 1887, the whole in white marble, about 8 m high (pss-archi's estimate).
// Four sirens by Eugène Delaplanche, on the corners, clasp fish that spout
// into the basin; above and behind them a columned edicule shelters four
// standing artists by Charles Degeorge: Philibert Delorme, Gérard Audran,
// Guillaume Coustou and Hippolyte Flandrin. The structure also carries
// griffins (Routard). It stands on the axis of rue Gasparin (fixed in 1878).
//
// The basin is the Métropole's survey: a wall on a circle of 11.44 m radius.
// No source gives the edicule's plan, its columns, the crowning, where the
// griffins sit or which way each artist looks: those are a guess (a square
// edicule, a column either side of each arch, a low dome, the griffins on
// the cornice's corners, Delorme facing rue Gasparin).
//
// The figures are sculpted with sculpt.js; the architecture shares the Louis
// XIV pedestal's marble (louisXIV.js). Five draw calls in all.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cone, ell, carve, sculpt } from './sculpt.js';
import { marbleMap } from './louisXIV.js';

export const BASIN_R = 11.44; // the wall's outer face (survey)
const RIM_IN = 10.9, RIM_TOP = 0.5, WATER_Y = 0.3;

const sym = (f) => { f(1); f(-1); };

// A standing artist, life size and a little over (2 m), feet on y = 0,
// facing +z. o: { robe (to the ankles), beret, beard, wig, tool }.
function artist(o) {
  const P = [];
  // Weight on the right leg, the left knee eased forward.
  sym((s) => {
    const fw = s < 0 ? 0.06 : 0;
    P.push(cone([s * 0.11, 0.05, 0.02 + fw * 0.3], [s * 0.12, 0.04, 0.24 + fw * 0.3], 0.05, 0.042, 0.03)); // shoe
    P.push(cone([s * 0.11, 0.08, 0.02 + fw * 0.3], [s * 0.1, 0.53, 0.03 + fw], 0.05, 0.062, 0.04)); // shin
    P.push(ell([s * 0.105, 0.32, -0.02 + fw * 0.5], [0.055, 0.11, 0.06], 0.04)); // calf
    P.push(cone([s * 0.1, 0.53, 0.03 + fw], [s * 0.1, 0.96, 0.0], 0.068, 0.105, 0.05)); // thigh
  });
  if (o.robe) {
    // A long gown falling in folds to the shoes.
    P.push(cone([0, 1.1, 0.0], [0, 0.08, 0.0], 0.2, 0.33, 0.08));
    for (let i = 0; i < 7; i++) {
      const a = -1.2 + (i / 6) * 2.4;
      P.push(cone([Math.sin(a) * 0.17, 1.0, Math.cos(a) * 0.12], [Math.sin(a) * 0.3, 0.1, Math.cos(a) * 0.26], 0.035, 0.05, 0.05));
    }
  } else {
    // A coat to the knees, open in front, its skirts flaring.
    P.push(cone([0, 1.12, -0.01], [0, 0.55, -0.03], 0.19, 0.28, 0.07));
    P.push(carve(ell([0, 0.62, 0.22], [0.13, 0.35, 0.12], 0.05)));
  }
  P.push(cone([0, 0.98, 0.0], [0, 1.45, 0.01], 0.175, 0.19, 0.07)); // torso
  P.push(ell([0, 1.37, 0.04], [0.2, 0.15, 0.13], 0.05)); // chest
  P.push(ell([0, 1.13, 0.04], [0.18, 0.12, 0.13], 0.05)); // waist
  sym((s) => P.push(ell([s * 0.2, 1.55, 0.0], [0.095, 0.085, 0.095], 0.04))); // shoulders
  // A cloak from the shoulders down the back, gathered over the left arm.
  P.push(cone([0, 1.55, -0.1], [0, 0.45, -0.2], 0.2, 0.27, 0.08));
  P.push(ell([-0.25, 1.2, 0.02], [0.08, 0.3, 0.12], 0.06, [0.1, 0, 0.15]));
  P.push(cone([0, 1.6, 0.0], [0, 1.7, 0.02], 0.062, 0.056, 0.03)); // neck
  P.push(ell([0, 1.62, 0.05], [0.11, 0.04, 0.09], 0.03)); // collar
  P.push(ell([0, 1.81, 0.03], [0.096, 0.122, 0.108], 0.03)); // head
  P.push(ell([0, 1.8, 0.137], [0.02, 0.036, 0.026], 0.014)); // nose
  P.push(ell([0, 1.85, 0.12], [0.072, 0.018, 0.022], 0.014)); // brow
  P.push(ell([0, 1.735, 0.11], [0.04, 0.028, 0.032], 0.014)); // chin
  sym((s) => P.push(carve(ell([s * 0.034, 1.816, 0.135], [0.018, 0.012, 0.014], 0.008)))); // eyes
  sym((s) => P.push(ell([s * 0.094, 1.8, 0.02], [0.018, 0.035, 0.022], 0.012))); // ears
  if (o.wig) {
    // The long curled wig of the Grand Siècle, falling to the shoulders.
    P.push(ell([0, 1.86, -0.01], [0.125, 0.11, 0.125], 0.03));
    sym((s) => P.push(cone([s * 0.1, 1.85, -0.01], [s * 0.14, 1.56, -0.02], 0.07, 0.085, 0.04)));
  } else P.push(ell([0, 1.865, 0.0], [0.1, 0.075, 0.105], 0.03)); // hair
  if (o.beret) P.push(ell([0.01, 1.925, 0.0], [0.13, 0.035, 0.125], 0.02, [0, 0, 0.12]));
  if (o.beard) P.push(ell([0, 1.73, 0.08], [0.075, 0.065, 0.055], 0.03));
  // The right arm hangs, holding the tool of the trade; the left is bent
  // to the chest under the cloak, holding a book or a roll.
  P.push(cone([0.21, 1.55, 0.0], [0.26, 1.26, 0.03], 0.058, 0.048, 0.04));
  P.push(cone([0.26, 1.26, 0.03], [0.24, 1.03, 0.11], 0.046, 0.038, 0.03));
  P.push(ell([0.235, 0.98, 0.13], [0.035, 0.055, 0.04], 0.02));
  P.push(cone([-0.21, 1.55, 0.0], [-0.25, 1.28, 0.02], 0.058, 0.048, 0.04));
  P.push(cone([-0.25, 1.28, 0.02], [-0.08, 1.3, 0.17], 0.046, 0.038, 0.03));
  P.push(ell([-0.06, 1.3, 0.19], [0.04, 0.035, 0.045], 0.02));
  if (o.tool === 'compass') { // the architect's dividers, points down
    P.push(cone([0.235, 0.98, 0.14], [0.2, 0.6, 0.16], 0.016, 0.008, 0.01));
    P.push(cone([0.235, 0.98, 0.14], [0.27, 0.6, 0.16], 0.016, 0.008, 0.01));
  } else if (o.tool === 'mallet') { // the sculptor's mallet
    P.push(cone([0.235, 0.98, 0.14], [0.235, 0.78, 0.17], 0.018, 0.018, 0.01));
    P.push(cone([0.19, 0.74, 0.17], [0.28, 0.74, 0.17], 0.06, 0.06, 0.01));
  } else if (o.tool === 'palette') { // the painter's palette and brush
    P.push(ell([0.27, 1.0, 0.12], [0.03, 0.15, 0.12], 0.01, [0, 0, 0.2]));
  } else { // the engraver's burin
    P.push(cone([0.235, 0.98, 0.14], [0.235, 0.86, 0.22], 0.012, 0.006, 0.01));
  }
  P.push(ell([-0.07, 1.3, 0.22], [0.13, 0.17, 0.035], 0.02, [0.25, 0.2, 0.1])); // book / roll
  return P;
}

// A siren seated on a rock at the corner of the base, legs over its edge,
// clasping to her breast a big fish whose mouth spouts the water. Seat at
// y = 0, facing +z. Returns the prims and where the mouth is.
function siren(lean) {
  const P = [];
  P.push(ell([0, -0.06, -0.04], [0.36, 0.13, 0.32], 0.1)); // the rock, low
  P.push(ell([0.14, -0.14, 0.14], [0.26, 0.12, 0.22], 0.1));
  P.push(ell([-0.16, -0.16, 0.1], [0.2, 0.1, 0.2], 0.1));
  P.push(ell([0, 0.1, 0.0], [0.19, 0.12, 0.16], 0.05)); // hips
  sym((s) => {
    const k = s * lean;
    P.push(cone([s * 0.08, 0.1, 0.04], [s * 0.09 + k * 0.05, 0.08, 0.4], 0.088, 0.062, 0.05)); // thigh
    P.push(ell([s * 0.09 + k * 0.05, 0.07, 0.41], [0.058, 0.055, 0.058], 0.03)); // knee
    P.push(cone([s * 0.09 + k * 0.05, 0.06, 0.42], [s * 0.1 + k * 0.08, -0.34, 0.48 - s * 0.08], 0.055, 0.038, 0.04)); // shin
    P.push(cone([s * 0.1 + k * 0.08, -0.36, 0.48 - s * 0.08], [s * 0.1 + k * 0.08, -0.4, 0.6 - s * 0.08], 0.036, 0.025, 0.02)); // foot
  });
  P.push(cone([0, 0.12, 0.0], [0, 0.5, 0.04], 0.135, 0.12, 0.06)); // torso
  P.push(ell([0, 0.3, 0.02], [0.125, 0.1, 0.095], 0.05)); // waist
  P.push(ell([0, 0.46, 0.04], [0.145, 0.12, 0.105], 0.05)); // ribs
  sym((s) => P.push(ell([s * 0.068, 0.46, 0.12], [0.055, 0.05, 0.045], 0.03))); // breasts
  sym((s) => P.push(ell([s * 0.15, 0.58, 0.01], [0.062, 0.05, 0.062], 0.03))); // shoulders
  P.push(cone([0, 0.6, 0.02], [0, 0.69, 0.04], 0.042, 0.038, 0.02)); // neck
  P.push(ell([0.01, 0.78, 0.04], [0.078, 0.098, 0.088], 0.03, [0.2, 0.25, 0])); // head, turned
  P.push(ell([0.03, 0.77, 0.125], [0.016, 0.028, 0.02], 0.012)); // nose
  P.push(ell([0, 0.81, -0.02], [0.085, 0.08, 0.08], 0.03)); // hair
  P.push(cone([0, 0.78, -0.07], [0.02, 0.42, -0.12], 0.07, 0.045, 0.04)); // hair down the back
  // The fish, head up and out, its tail curled down between her thighs.
  P.push(cone([0, 0.26, 0.17], [0, 0.6, 0.27], 0.05, 0.095, 0.04));
  P.push(ell([0, 0.64, 0.31], [0.085, 0.1, 0.11], 0.03, [-0.6, 0, 0])); // its head
  P.push(ell([0, 0.2, 0.15], [0.1, 0.07, 0.02], 0.02, [0.3, 0, 0])); // tail fin
  P.push(ell([0, 0.43, 0.27], [0.012, 0.11, 0.06], 0.01)); // dorsal fin
  P.push(carve(ell([0, 0.69, 0.39], [0.04, 0.035, 0.05], 0.01))); // the open mouth
  // Her arms round it.
  sym((s) => {
    P.push(cone([s * 0.16, 0.57, 0.01], [s * 0.18, 0.39, 0.11], 0.044, 0.036, 0.03));
    P.push(cone([s * 0.18, 0.39, 0.11], [s * 0.05, 0.45, 0.25], 0.035, 0.027, 0.03));
    P.push(ell([s * 0.035, 0.46, 0.27], [0.03, 0.045, 0.03], 0.015));
  });
  return { prims: P, mouth: [0, 0.7, 0.4] };
}

// A griffin crouched on a corner block, wings half raised: lion's body,
// eagle's head. Feet at y = 0, facing +z.
function griffin() {
  const P = [];
  P.push(ell([0, 0.25, -0.05], [0.15, 0.16, 0.3], 0.06)); // body
  P.push(ell([0, 0.32, 0.18], [0.14, 0.17, 0.15], 0.06)); // chest
  sym((s) => {
    P.push(cone([s * 0.09, 0.22, 0.2], [s * 0.09, 0.03, 0.3], 0.045, 0.03, 0.03)); // forelegs
    P.push(ell([s * 0.09, 0.03, 0.33], [0.04, 0.03, 0.06], 0.02)); // claws
    P.push(ell([s * 0.11, 0.14, -0.22], [0.06, 0.13, 0.14], 0.04)); // haunches
    P.push(ell([s * 0.12, 0.42, -0.08], [0.03, 0.2, 0.22], 0.03, [-0.7, 0, s * 0.35])); // wing
  });
  P.push(cone([0, 0.36, 0.22], [0, 0.5, 0.3], 0.08, 0.06, 0.04)); // neck
  P.push(ell([0, 0.53, 0.32], [0.065, 0.07, 0.08], 0.03)); // head
  P.push(cone([0, 0.53, 0.38], [0, 0.48, 0.45], 0.03, 0.008, 0.015)); // beak
  P.push(cone([0, 0.18, -0.32], [0, 0.04, -0.4], 0.03, 0.02, 0.03)); // tail
  return P;
}

// White marble out of doors: greyed where the rain does not wash it, dark
// in the folds, the tops a little grimy. Linear colours.
function marblePaint(p, n, open) {
  const up = Math.max(0, n.y), down = Math.max(0, -n.y);
  const h = Math.sin(p.x * 23.1 + p.z * 11.7) * Math.sin(p.y * 17.3 - p.z * 7.9);
  const k = (0.5 + 0.5 * Math.min(1, open * 1.25)) * (1 - down * 0.25) * (1 - up * 0.08 + h * 0.03);
  return [0.74 * k, 0.725 * k, 0.69 * k];
}

// Marble uv on any surface: planar, along the face's main axis (metres /
// 3.2, the pedestal's scale).
function marbleUV(g) {
  const P = g.attributes.position, N = g.attributes.normal;
  const uv = new Float32Array(P.count * 2);
  for (let i = 0; i < P.count; i++) {
    const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
    const u = ax > az && ax > ay ? P.getZ(i) : P.getX(i);
    const v = ay > ax && ay > az ? P.getZ(i) : P.getY(i);
    uv[i * 2] = u / 3.2 + 0.2; uv[i * 2 + 1] = v / 3.2;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function tinted(g, c) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return marbleUV(g);
}

const WHITE = [0.97, 0.97, 0.96], STONE = [0.86, 0.84, 0.8], SHADE = [0.8, 0.8, 0.79];

// The architecture, in the fountain's frame (+z towards rue Gasparin).
function architecture() {
  const geos = [];
  const box = (w, h, d, x, y, z, c = WHITE) => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.translate(x, y + h / 2, z);
    geos.push(tinted(b, c));
  };
  const lathe = (prof, seg, y, c = WHITE, x = 0, z = 0) => {
    const l = new THREE.LatheGeometry(prof.map(([r, yy]) => new THREE.Vector2(r, yy)), seg);
    l.translate(x, y, z);
    geos.push(tinted(l, c));
  };
  // The basin's wall: its outer face, a rounded coping one sits on, the
  // inner face going down under the water.
  lathe([[BASIN_R, 0], [BASIN_R, 0.38], [BASIN_R + 0.05, 0.4], [BASIN_R + 0.06, 0.45], [BASIN_R + 0.03, 0.49], [BASIN_R - 0.03, RIM_TOP],
    [RIM_IN + 0.04, RIM_TOP], [RIM_IN, 0.48], [RIM_IN - 0.02, 0.44], [RIM_IN - 0.02, 0.41], [RIM_IN, 0.39], [RIM_IN, WATER_Y - 0.15]], 160, 0, STONE);
  // The round step rising out of the water.
  lathe([[3.75, WATER_Y - 0.15], [3.75, 0.5], [3.7, 0.56], [3.55, 0.6], [2.0, 0.6]], 72, 0, STONE);
  // The base: a square block with its plinth and capping, the sirens on its
  // corners; the die with framed panels; the edicule's floor.
  box(4.4, 0.12, 4.4, 0, 0.6, 0, STONE);
  box(4.2, 0.62, 4.2, 0, 0.62, 0);
  box(4.36, 0.1, 4.36, 0, 1.22, 0);
  box(3.2, 0.12, 3.2, 0, 1.32, 0);
  box(3.0, 0.92, 3.0, 0, 1.44, 0);
  box(3.32, 0.1, 3.32, 0, 2.36, 0);
  box(3.5, 0.14, 3.5, 0, 2.46, 0);
  for (let f = 0; f < 4; f++) { // the die's framed panels
    const a = (f * Math.PI) / 2;
    const bar = (u, y, lu, ly) => {
      const b = new THREE.BoxGeometry(lu, ly, 0.05);
      b.translate(u, y, 1.525);
      b.rotateY(a);
      geos.push(tinted(b, WHITE));
    };
    bar(0, 2.2, 2.2, 0.08); bar(0, 1.62, 2.2, 0.08); bar(-1.06, 1.91, 0.08, 0.5); bar(1.06, 1.91, 0.08, 0.5);
  }
  // The edicule: four walls each pierced by a round arch, a column either
  // side of it, the core inside the statues stand against.
  const H = 2.85, Y0 = 2.6, T = 0.32, HALF = 1.7, AW = 0.8, SPRING = 1.85;
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2;
    const sh = new THREE.Shape();
    sh.moveTo(-HALF, 0); sh.lineTo(HALF, 0); sh.lineTo(HALF, H); sh.lineTo(-HALF, H); sh.lineTo(-HALF, 0);
    const hole = new THREE.Path();
    hole.moveTo(-AW, 0); hole.lineTo(-AW, SPRING); hole.absarc(0, SPRING, AW, Math.PI, 0, true); hole.lineTo(AW, 0); hole.lineTo(-AW, 0);
    sh.holes.push(hole);
    const e = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false, curveSegments: 20 });
    e.translate(0, Y0, HALF - T);
    e.rotateY(a);
    geos.push(tinted(e, WHITE));
    // The arch's moulded archivolt: a thin band round the opening.
    const band = new THREE.TorusGeometry(AW + 0.06, 0.05, 6, 20, Math.PI);
    band.translate(0, Y0 + SPRING, HALF + 0.01);
    band.rotateY(a);
    geos.push(tinted(band, WHITE));
    // The columns: plinth, torus base, tapering shaft, a leafy bell under
    // the abacus.
    for (const u of [-1.24, 1.24]) {
      const cx = Math.cos(a) * u + Math.sin(a) * (HALF + 0.17), cz = -Math.sin(a) * u + Math.cos(a) * (HALF + 0.17);
      box(0.4, 0.1, 0.4, cx, Y0, cz);
      lathe([[0.19, 0], [0.19, 0.05], [0.165, 0.1], [0.17, 0.13], [0.145, 0.16], [0.135, 0.2], [0.128, 1.2], [0.115, 2.38], [0.135, 2.4], [0.135, 2.44],
        [0.125, 2.46], [0.15, 2.56], [0.18, 2.64], [0.2, 2.68], [0, 2.68]], 16, Y0 + 0.1, WHITE, cx, cz);
      box(0.44, 0.07, 0.44, cx, Y0 + 2.78, cz);
    }
    // The statue's socle.
    box(0.66, 0.2, 0.56, Math.sin(a) * 0.76, Y0, Math.cos(a) * 0.76);
  }
  box(0.92, H, 0.92, 0, Y0, 0, SHADE); // the core
  // Entablature, cornice, attic, the corner blocks the griffins crouch on.
  const E = Y0 + H;
  box(4.2, 0.22, 4.2, 0, E, 0); // over the columns
  box(4.1, 0.28, 4.1, 0, E + 0.22, 0);
  box(4.35, 0.06, 4.35, 0, E + 0.5, 0);
  box(4.62, 0.14, 4.62, 0, E + 0.56, 0);
  box(3.3, 0.5, 3.3, 0, E + 0.7, 0);
  box(3.45, 0.08, 3.45, 0, E + 1.2, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.5, 0.28, 0.5, sx * 1.86, E + 0.7, sz * 1.86);
  // The low dome and its finial.
  const dome = [];
  for (let i = 0; i <= 10; i++) { const t = (i / 10) * (Math.PI / 2); dome.push([0.02 + 1.48 * Math.cos(t), 0.85 * Math.sin(t)]); }
  dome.push([0, 0.85]);
  lathe(dome, 48, E + 1.28);
  lathe([[0.26, 0], [0.26, 0.06], [0.14, 0.12], [0.12, 0.18], [0.19, 0.27], [0.21, 0.34], [0.16, 0.42], [0.06, 0.5], [0, 0.53]], 20, E + 2.1);
  return mergeGeometries(geos);
}

// A tileable ripple normal map for the basin's water.
export function rippleNormals() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d'), img = x.createImageData(S, S);
  // Many small wave trains in all directions, none dominant: no pattern.
  let seed = 517;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const waves = [];
  for (let k = 0; k < 28; k++) {
    const f = 4 + Math.floor(r() * 22), a = r() * Math.PI * 2;
    waves.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), r() * 6.283]);
  }
  const H = new Float32Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let h = 0;
    for (const [kx, ky, ph] of waves) h += Math.sin(((kx * i + ky * j) / S) * Math.PI * 2 + ph) / (Math.hypot(kx, ky) + 1);
    H[j * S + i] = h;
  }
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const dx = H[j * S + ((i + 1) % S)] - H[j * S + ((i + S - 1) % S)];
    const dy = H[((j + 1) % S) * S + i] - H[((j + S - 1) % S) * S + i];
    const nx = -dx * 4, ny = -dy * 4, l = Math.hypot(nx, ny, 1);
    const o = (j * S + i) * 4;
    img.data[o] = (nx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

// The jets' water: streaks broken along their length (u), for scrolling.
function streakTexture() {
  const W = 256, Hh = 32, c = document.createElement('canvas');
  c.width = W; c.height = Hh;
  const x = c.getContext('2d');
  x.fillStyle = '#9a9a9a'; x.fillRect(0, 0, W, Hh);
  let seed = 9;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 90; k++) {
    const v = 140 + r() * 115;
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(r() * W, r() * Hh, 8 + r() * 40, 1 + r() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

// Foam where a jet falls in: a soft ring broken into bubbles.
function foamTexture() {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  let seed = 31;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.6)'); g.addColorStop(0.3, 'rgba(255,255,255,0.3)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  for (let k = 0; k < 120; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * S * 0.45;
    x.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.5})`;
    x.beginPath(); x.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1 + r() * 3, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.center.set(0.5, 0.5);
  return t;
}

let FIGS = null;
// The sirens are larger than life, as the figures of a fountain this size
// are (a guess: no source gives their size).
const SIREN_K = 1.3;

// The fountain at (x, z), its front (+z) turned by ry. Returns the group
// and an update(dt, time) that runs the water.
export function buildJacobins(x, z, ry) {
  const grp = new THREE.Group();
  grp.name = 'fontaineJacobins';
  const marble = new THREE.MeshStandardMaterial({ map: marbleMap(), vertexColors: true, roughness: 0.45, metalness: 0 });
  const arch = new THREE.Mesh(architecture(), marble);
  arch.castShadow = arch.receiveShadow = true;
  grp.add(arch);

  // The figures: the artists in their arches, the sirens on the corners,
  // the griffins on the cornice. Delorme looks down rue Gasparin.
  if (!FIGS) {
    // Each figure sculpted once in its own frame, then turned into place.
    const opts = { cell: 0.036, paint: marblePaint, open: 0.07 };
    const parts = [], mouths = [];
    const put = (geo, a, px, py, pz, k = 1) => { const g = geo.clone(); g.scale(k, k, k); g.rotateY(a); g.translate(px, py, pz); parts.push(g); };
    const who = [{ robe: true, beret: true, beard: true, tool: 'compass' }, { wig: true, tool: 'burin' }, { wig: true, tool: 'mallet' }, { tool: 'palette' }];
    who.forEach((o, i) => {
      const a = (i * Math.PI) / 2;
      put(sculpt(artist(o), opts), a, Math.sin(a) * 0.78, 2.8, Math.cos(a) * 0.78);
    });
    const sirens = [siren(-1), siren(1)], sirenGeo = sirens.map((s) => sculpt(s.prims, opts));
    const grif = sculpt(griffin(), opts);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2, c = Math.cos(a), sn = Math.sin(a);
      const R = 2.78, Y = 1.32, K = SIREN_K;
      put(sirenGeo[i % 2], a, sn * R, Y, c * R, K);
      const [mx, my, mz] = sirens[i % 2].mouth.map((v) => v * K);
      mouths.push({ x: mx * c + mz * sn + sn * R, y: my + Y, z: -mx * sn + mz * c + c * R, a });
      put(grif, a, sn * 1.86 * Math.SQRT2, 5.45 + 0.98, c * 1.86 * Math.SQRT2);
    }
    FIGS = { geo: mergeGeometries(parts), mouths };
  }
  const figs = new THREE.Mesh(FIGS.geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 }));
  figs.castShadow = figs.receiveShadow = true;
  grp.add(figs);

  // The basin's water: shallow, green-grey over the pale floor, rippled,
  // mirroring the square (the environment as its own map, as the shop
  // glass does: realShops.js).
  const ripples = rippleNormals();
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2f403c, roughness: 0.05, metalness: 0, normalMap: ripples, normalScale: new THREE.Vector2(0.12, 0.12) });
  const wg = new THREE.RingGeometry(3.7, RIM_IN, 96, 1);
  wg.rotateX(-Math.PI / 2);
  wg.translate(0, WATER_Y, 0);
  // (planar uv in metres for the ripples)
  const wp = wg.attributes.position, wuv = wg.attributes.uv;
  for (let i = 0; i < wp.count; i++) wuv.setXY(i, wp.getX(i) / 12, wp.getZ(i) / 12);
  const water = new THREE.Mesh(wg, waterMat);
  water.receiveShadow = true;
  water.onBeforeRender = (r, scene) => {
    waterMat.envMap = scene.environment;
    waterMat.envMapIntensity = Math.min(1.6, scene.environmentIntensity * 2.6);
  };
  grp.add(water);

  // The jets: from each fish's mouth, out and down into the basin.
  const jets = [], splashes = [];
  for (const m of FIGS.mouths) {
    const dx = Math.sin(m.a), dz = Math.cos(m.a);
    const vh = 2.9, vy = 1.4, g = 9.81;
    const tEnd = (vy + Math.sqrt(vy * vy + 2 * g * (m.y - WATER_Y))) / g;
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * tEnd;
      pts.push(new THREE.Vector3(m.x + dx * vh * t, m.y + vy * t - 0.5 * g * t * t, m.z + dz * vh * t));
    }
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.03, 7, false);
    // The stream thickens and loosens as it falls.
    const tp = tube.attributes.position, tuv = tube.attributes.uv;
    const centre = new THREE.Vector3();
    const curve = new THREE.CatmullRomCurve3(pts);
    for (let i = 0; i < tp.count; i++) {
      const u = tuv.getX(i);
      curve.getPointAt(Math.min(1, u), centre);
      const k = 1 + u * 0.9;
      tp.setXYZ(i, centre.x + (tp.getX(i) - centre.x) * k, centre.y + (tp.getY(i) - centre.y) * k, centre.z + (tp.getZ(i) - centre.z) * k);
    }
    jets.push(tube);
    const end = pts[pts.length - 1];
    const sp = new THREE.CircleGeometry(0.42, 20);
    sp.rotateX(-Math.PI / 2);
    sp.translate(end.x, WATER_Y + 0.012, end.z);
    splashes.push(sp);
  }
  const streaks = streakTexture();
  const jetMat = new THREE.MeshStandardMaterial({ color: 0xe9f1f2, alphaMap: streaks, transparent: true, opacity: 0.8, roughness: 0.12, metalness: 0, depthWrite: false });
  const jetMesh = new THREE.Mesh(mergeGeometries(jets), jetMat);
  grp.add(jetMesh);
  const foam = foamTexture();
  const foamMat = new THREE.MeshStandardMaterial({ color: 0xf4f7f7, alphaMap: foam, transparent: true, opacity: 0.75, roughness: 0.6, depthWrite: false });
  const foamMesh = new THREE.Mesh(mergeGeometries(splashes), foamMat);
  grp.add(foamMesh);

  grp.position.set(x, 0, z);
  grp.rotation.y = ry;
  grp.updateMatrixWorld(true);
  for (const m of [arch, figs, water, jetMesh, foamMesh]) m.matrixAutoUpdate = false;
  return {
    group: grp,
    update(dt, time) {
      ripples.offset.set((time * 0.021) % 1, (time * 0.013) % 1);
      streaks.offset.x = (-time * 1.3) % 1;
      foam.rotation = time * 0.7;
    },
  };
}
