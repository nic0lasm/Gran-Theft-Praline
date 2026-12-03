// The equestrian statue of Louis XIV on place Bellecour (François-Frédéric
// Lemot, cast in bronze in Paris, set up in 1825): the king "à la romaine",
// bareheaded in his long wig and a laurel wreath, cuirass and cloak, riding
// without stirrups, the baton of command in his right hand, the reins in his
// left; the horse at a walk, right foreleg raised, turned towards
// Fourvière. 5.20 m high and 5.40 m long (the Métropole's figures for its
// removal in July 2023).
//
// Horse and rider are sculpted as one blended field (sculpt.js), in life
// size, then scaled to the cast's length. The bronze was restored in
// 2023-2024: a dark waxed brown, lighter where rain washes the top surfaces,
// near black in the folds.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cone, ell, carve, sculpt } from './sculpt.js';

export const STATUE_LENGTH = 5.4;

// Life size, metres; the horse walks towards +z, its hooves on y = 0.
export function figure() {
  const P = [];
  const sym = (f) => { f(1); f(-1); };
  // --- The horse's body: barrel, chest, withers, croup and haunches.
  P.push(ell([0, 1.2, 0.0], [0.35, 0.39, 0.64], 0.1));
  P.push(ell([0, 1.0, 0.08], [0.3, 0.24, 0.52], 0.12)); // belly
  P.push(ell([0, 1.15, 0.6], [0.31, 0.38, 0.32], 0.12)); // chest
  P.push(ell([0, 1.0, 0.72], [0.17, 0.2, 0.14], 0.08)); // breast
  P.push(ell([0, 1.46, 0.36], [0.12, 0.12, 0.24], 0.1)); // withers
  sym((s) => P.push(ell([s * 0.14, 1.32, 0.52], [0.11, 0.26, 0.17], 0.1, [0.45, 0, 0]))); // shoulder blades
  P.push(ell([0, 1.29, -0.58], [0.35, 0.35, 0.4], 0.12)); // croup
  sym((s) => P.push(ell([s * 0.18, 1.17, -0.68], [0.18, 0.32, 0.27], 0.1))); // haunches
  P.push(ell([0, 1.46, -0.5], [0.12, 0.08, 0.2], 0.1)); // loins
  // --- Neck, arched and proud, and the head drawn in.
  P.push(cone([0, 1.28, 0.62], [0, 1.66, 0.86], 0.31, 0.2, 0.12));
  P.push(cone([0, 1.66, 0.86], [0, 1.93, 1.0], 0.2, 0.135, 0.09));
  P.push(ell([0, 1.71, 0.74], [0.11, 0.28, 0.14], 0.09, [-0.75, 0, 0])); // crest
  P.push(ell([0, 1.5, 0.84], [0.13, 0.2, 0.12], 0.1, [-0.5, 0, 0])); // throat
  P.push(cone([0, 1.96, 1.05], [0, 1.58, 1.31], 0.11, 0.08, 0.05)); // face
  P.push(ell([0, 1.86, 1.06], [0.105, 0.13, 0.12], 0.05)); // cheeks
  P.push(ell([0, 1.59, 1.31], [0.075, 0.09, 0.09], 0.04)); // muzzle
  sym((s) => {
    P.push(cone([s * 0.045, 2.0, 1.02], [s * 0.06, 2.15, 0.98], 0.03, 0.008, 0.02)); // ears
    P.push(ell([s * 0.08, 1.88, 1.13], [0.02, 0.022, 0.03], 0.012)); // eyes
    P.push(carve(ell([s * 0.035, 1.57, 1.37], [0.018, 0.022, 0.02], 0.01))); // nostrils
  });
  // Mane: locks falling to the off side along the crest; forelock.
  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const y = 1.5 + t * 0.48, z = 0.48 + t * 0.53 - t * t * 0.05;
    P.push(ell([-0.07, y - 0.03, z], [0.05, 0.09, 0.055], 0.04, [-0.6 + t * 0.4, 0, 0.5]));
    P.push(ell([0.01, y + 0.03, z - 0.02], [0.04, 0.06, 0.06], 0.04, [-0.6, 0, 0]));
  }
  P.push(ell([0, 1.97, 1.11], [0.04, 0.06, 0.03], 0.03, [0.4, 0, 0]));
  // Tail, set high and falling in a thick switch.
  P.push(cone([0, 1.34, -0.9], [0, 1.22, -1.07], 0.07, 0.08, 0.05));
  P.push(cone([0, 1.22, -1.07], [0, 0.86, -1.13], 0.08, 0.095, 0.05));
  P.push(cone([0, 0.86, -1.13], [0.02, 0.58, -1.06], 0.095, 0.05, 0.05));
  // --- Legs. A planted foreleg: forearm, knee, cannon, fetlock, hoof.
  const fore = (x) => {
    P.push(cone([x, 1.08, 0.56], [x, 0.84, 0.53], 0.14, 0.1, 0.08));
    P.push(cone([x, 0.96, 0.5], [x, 0.52, 0.55], 0.1, 0.065, 0.06));
    P.push(ell([x, 0.5, 0.555], [0.06, 0.07, 0.065], 0.03));
    P.push(cone([x, 0.5, 0.555], [x, 0.17, 0.565], 0.05, 0.045, 0.03));
    P.push(ell([x, 0.15, 0.575], [0.055, 0.06, 0.065], 0.03));
    P.push(cone([x, 0.14, 0.58], [x, 0.06, 0.635], 0.045, 0.045, 0.02));
    P.push(cone([x, 0.07, 0.64], [x, -0.01, 0.67], 0.055, 0.07, 0.02));
  };
  // The raised foreleg: forearm swung forward, cannon hanging, hoof tucked.
  const raised = (x) => {
    P.push(cone([x, 1.08, 0.58], [x, 0.88, 0.62], 0.14, 0.1, 0.08));
    P.push(cone([x, 0.96, 0.54], [x, 0.74, 0.84], 0.1, 0.065, 0.06));
    P.push(ell([x, 0.73, 0.85], [0.06, 0.07, 0.065], 0.03));
    P.push(cone([x, 0.73, 0.85], [x, 0.43, 0.76], 0.05, 0.045, 0.03));
    P.push(ell([x, 0.41, 0.75], [0.055, 0.06, 0.065], 0.03));
    P.push(cone([x, 0.4, 0.75], [x, 0.33, 0.69], 0.045, 0.045, 0.02));
    P.push(cone([x, 0.33, 0.685], [x, 0.27, 0.64], 0.055, 0.068, 0.02));
  };
  // A hind leg: thigh to the stifle, gaskin to the hock, cannon, hoof.
  const hind = (x, back) => {
    const xs = x * 1.12, xh = x * 0.85;
    P.push(cone([x, 1.2, -0.62], [xs, 0.92, -0.47], 0.16, 0.12, 0.1));
    P.push(cone([xs, 0.92, -0.47], [xh, 0.55, -0.78 - back * 0.3], 0.11, 0.06, 0.06));
    P.push(ell([xh, 0.55, -0.79 - back * 0.3], [0.055, 0.08, 0.075], 0.03));
    P.push(cone([xh, 0.52, -0.78 - back * 0.3], [xh, 0.16, -0.72 - back], 0.05, 0.045, 0.03));
    P.push(ell([xh, 0.14, -0.71 - back], [0.055, 0.06, 0.065], 0.03));
    P.push(cone([xh, 0.13, -0.71 - back], [xh, 0.06, -0.655 - back], 0.045, 0.045, 0.02));
    P.push(cone([xh, 0.07, -0.65 - back], [xh, -0.01, -0.62 - back], 0.055, 0.068, 0.02));
  };
  fore(-0.17); raised(0.17); hind(0.16, 0); hind(-0.16, 0.12);
  // --- The housing: a cloth thrown over the back, its edges hanging.
  P.push(ell([0, 1.5, -0.02], [0.37, 0.11, 0.38], 0.05));
  sym((s) => P.push(ell([s * 0.33, 1.34, -0.02], [0.03, 0.17, 0.3], 0.03, [0, 0, s * 0.15])));
  // --- The king, a little over life size against the horse, as cast.
  const king = P.length;
  P.push(ell([0, 1.68, 0.02], [0.19, 0.13, 0.15], 0.05)); // seat
  P.push(ell([0, 1.62, 0.06], [0.25, 0.1, 0.22], 0.05)); // tunic skirt
  sym((s) => {
    P.push(cone([s * 0.12, 1.68, 0.05], [s * 0.34, 1.4, 0.28], 0.1, 0.07, 0.05)); // thigh
    P.push(ell([s * 0.35, 1.38, 0.28], [0.06, 0.065, 0.065], 0.03)); // knee
    P.push(cone([s * 0.35, 1.38, 0.28], [s * 0.36, 0.98, 0.2], 0.058, 0.04, 0.04)); // shin
    P.push(ell([s * 0.355, 1.22, 0.235], [0.05, 0.11, 0.055], 0.04)); // calf
    P.push(cone([s * 0.36, 0.98, 0.2], [s * 0.37, 0.92, 0.33], 0.04, 0.028, 0.03)); // foot, no stirrup
  });
  P.push(cone([0, 1.74, 0.0], [0, 2.08, -0.02], 0.15, 0.17, 0.06)); // torso
  P.push(ell([0, 2.03, 0.035], [0.2, 0.17, 0.13], 0.05)); // cuirass
  sym((s) => P.push(ell([s * 0.18, 2.13, -0.01], [0.08, 0.07, 0.08], 0.04))); // shoulders
  P.push(cone([0, 2.17, -0.01], [0, 2.28, 0.0], 0.06, 0.055, 0.03)); // neck
  P.push(ell([0, 2.36, 0.025], [0.083, 0.108, 0.098], 0.03)); // head
  P.push(ell([0, 2.35, 0.118], [0.018, 0.035, 0.025], 0.015)); // nose
  P.push(ell([0, 2.41, -0.015], [0.115, 0.095, 0.115], 0.04)); // wig
  sym((s) => P.push(ell([s * 0.1, 2.26, -0.02], [0.065, 0.16, 0.08], 0.04))); // its long curls
  P.push(ell([0, 2.25, -0.09], [0.12, 0.17, 0.07], 0.04));
  // Right arm reaching forward with the baton; left hand on the reins.
  P.push(cone([0.19, 2.12, 0.0], [0.29, 1.96, 0.18], 0.058, 0.045, 0.04));
  P.push(cone([0.29, 1.96, 0.18], [0.32, 1.93, 0.41], 0.045, 0.035, 0.03));
  P.push(ell([0.325, 1.93, 0.44], [0.035, 0.045, 0.045], 0.02));
  P.push(cone([-0.19, 2.12, 0.0], [-0.25, 1.9, 0.1], 0.058, 0.045, 0.04));
  P.push(cone([-0.25, 1.9, 0.1], [-0.1, 1.83, 0.3], 0.045, 0.035, 0.03));
  P.push(ell([-0.09, 1.83, 0.32], [0.035, 0.04, 0.045], 0.02));
  // The cloak from the shoulders over the horse's croup.
  P.push(ell([0, 1.97, -0.13], [0.24, 0.27, 0.06], 0.06, [0.3, 0, 0]));
  P.push(ell([0.07, 1.73, -0.3], [0.22, 0.2, 0.055], 0.06, [0.95, 0, 0.18]));
  P.push(ell([-0.08, 1.6, -0.42], [0.2, 0.13, 0.05], 0.05, [1.2, 0, -0.2]));
  P.push(ell([-0.24, 1.85, -0.07], [0.05, 0.26, 0.12], 0.05, [0.2, 0, 0.1])); // a fold down the side
  for (let i = king; i < P.length; i++) Object.assign(P[i], rider(P[i]));
  return P;
}

// The rider is drawn life size and scaled about his seat.
const SEAT = [0, 1.56, 0.02], KING = 1.1;
const kp = (q) => q.map((v, a) => SEAT[a] + (v - SEAT[a]) * KING);
function rider(p) {
  return p.t === 0 ? { a: kp(p.a), b: kp(p.b), ra: p.ra * KING, rb: p.rb * KING, k: p.k * KING } : { c: kp(p.c), r: p.r.map((v) => v * KING), k: p.k * KING };
}

// The thin parts the grid cannot hold: reins, baton, wreath.
function fittings() {
  const geos = [];
  const tube = (pts, r) => geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 16, r, 5, false));
  for (const s of [1, -1]) tube([kp([-0.09, 1.83, 0.33]), [s * 0.05, 1.74, 0.75], [s * 0.07, 1.61, 1.27]], 0.012); // reins
  tube([[0.355, 1.93, 0.48], [0.38, 1.97, 0.62], [0.395, 2.0, 0.76]].map(kp), 0.026); // baton
  const wreath = new THREE.TorusGeometry(0.1 * KING, 0.018, 5, 16);
  wreath.rotateX(Math.PI / 2 - 0.15);
  wreath.translate(...kp([0, 2.42, 0.02]));
  geos.push(wreath);
  return geos;
}

// Waxed bronze, restored in 2024: dark brown, lighter where the rain washes
// the tops, near black in the folds. Colours are linear.
export function paint(p, n, open) {
  const up = Math.max(0, n.y);
  const h = Math.sin(p.x * 37.1 + p.y * 11.3) * Math.sin(p.z * 23.7 - p.y * 7.9);
  const lit = up * (0.5 + 0.5 * open);
  const dark = 1 - Math.min(1, open * 1.3);
  const r = 0.1 + lit * 0.07 - dark * 0.06 + h * 0.008;
  const g = 0.074 + lit * 0.06 - dark * 0.045 + h * 0.006;
  const b = 0.046 + lit * 0.035 - dark * 0.03;
  return [Math.max(0.015, r), Math.max(0.012, g), Math.max(0.008, b)];
}

let CACHE = null;
// Returns a mesh standing on y = 0, facing +z, at the cast's size.
export function buildLouisXIV() {
  if (!CACHE) {
    const body = sculpt(figure(), { cell: 0.022, paint, open: 0.08 });
    const fit = fittings().map((g) => {
      const c = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < c.length; i += 3) { c[i] = 0.08; c[i + 1] = 0.06; c[i + 2] = 0.038; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.deleteAttribute('uv');
      return g;
    });
    const geo = mergeGeometries([body, ...fit]);
    geo.computeBoundingBox();
    const bb = geo.boundingBox, s = STATUE_LENGTH / (bb.max.z - bb.min.z), y0 = bb.min.y;
    geo.scale(s, s, s);
    geo.translate(0, -(y0 + 0.02) * s, 0);
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    CACHE = geo;
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42 });
  const m = new THREE.Mesh(CACHE, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// ---- The pedestal ----------------------------------------------------------
// Carrara marble (some 22 tonnes, the Métropole says; its top slab was
// replaced in the 2024 restoration, when the king's name, re-cut in 1943,
// was gilded). Two steps, the low socle where the Coustous' Rhône and Saône
// lay from 1957 until they went to the Musée des Beaux-Arts in 2021, a die
// with framed panels, a moulded cornice and the top slab. Long axis along x.

// A rectangular "lathe": rings [hx, hz, y] joined face to face, uv in metres
// (u along the side, v along the profile).
function rectLathe(rings) {
  const pos = [], uv = [], col = [];
  let v0 = 0;
  for (let r = 0; r < rings.length - 1; r++) {
    const [ax, az, ay] = rings[r], [bx, bz, by] = rings[r + 1];
    const dv = Math.hypot(by - ay, Math.max(Math.abs(bx - ax), Math.abs(bz - az)));
    const v1 = v0 + dv;
    // Grime: darker near the ground, a grey wash under the cornice.
    const shade = (y) => 0.8 + 0.2 * Math.min(1, y / 0.9);
    // The four sides, counter-clockwise seen from above: +z, +x, -z, -x.
    const corners = (hx, hz) => [[-hx, hz], [hx, hz], [hx, -hz], [-hx, -hz]];
    const A = corners(ax, az), Bc = corners(bx, bz);
    for (let s = 0; s < 4; s++) {
      const a0 = A[s], a1 = A[(s + 1) % 4], b0 = Bc[s], b1 = Bc[(s + 1) % 4];
      const ux = s % 2 === 0; // the side runs along x
      const u = (p) => (ux ? p[0] : p[1]) + s * 0.37;
      const quad = [[a0, ay, v0], [a1, ay, v0], [b1, by, v1], [a0, ay, v0], [b1, by, v1], [b0, by, v1]];
      for (const [p, y, v] of quad) {
        pos.push(p[0], y, p[1]);
        uv.push(u(p) / 3.2, v / 3.2);
        const c = shade(y);
        col.push(c, c, c * 0.985);
      }
    }
    v0 = v1;
  }
  const top = rings[rings.length - 1];
  const [hx, hz, y] = top;
  for (const [x, z] of [[-hx, -hz], [-hx, hz], [hx, hz], [-hx, -hz], [hx, hz], [hx, -hz]]) {
    pos.push(x, y, z); uv.push(x / 3.2, z / 3.2); col.push(1, 1, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// A quarter round between offsets o0 and o1 (from hx, hz) and heights y0 and
// y1, as rings: bulging (a torus, an ovolo) when convex, else hollow (a cove).
function arc(o0, o1, y0, y1, hx, hz, convex, n = 4) {
  const out = [], s = convex === o1 > o0;
  for (let i = 1; i <= n; i++) {
    const t = (i / n) * Math.PI / 2;
    const fo = s ? Math.sin(t) : 1 - Math.cos(t), fy = s ? 1 - Math.cos(t) : Math.sin(t);
    const o = o0 + (o1 - o0) * fo;
    out.push([hx + o, hz + o, y0 + (y1 - y0) * fy]);
  }
  return out;
}

let MARBLE = null;
// The white marble shared by the monuments of the square.
export function marbleMap() {
  if (!MARBLE) MARBLE = marbleTexture();
  return MARBLE;
}

function marbleTexture() {
  const W = 1024, c = document.createElement('canvas');
  c.width = c.height = W;
  const x = c.getContext('2d');
  let seed = 4111;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  x.fillStyle = '#efece6'; x.fillRect(0, 0, W, W);
  // Soft clouds of grey in the white.
  for (let k = 0; k < 260; k++) {
    const px = r() * W, py = r() * W, rad = 20 + r() * 110;
    const g = x.createRadialGradient(px, py, 0, px, py, rad);
    const v = 196 + r() * 30;
    g.addColorStop(0, `rgba(${v},${v},${v + 4},${0.07 + r() * 0.08})`); g.addColorStop(1, `rgba(${v},${v},${v + 4},0)`);
    x.fillStyle = g; x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  // Veins: wandering grey lines, a few forking, mostly running one way.
  const vein = (px, py, ang, len, w, a) => {
    x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < len; s += 6) {
      ang += (r() - 0.5) * 0.5;
      px += Math.cos(ang) * 6; py += Math.sin(ang) * 6;
      x.lineTo(px, py);
      if (r() < 0.012 && w > 0.6) vein(px, py, ang + (r() - 0.5) * 1.6, len * 0.4, w * 0.6, a * 0.8);
    }
    x.strokeStyle = `rgba(118,120,126,${a})`; x.lineWidth = w; x.stroke();
  };
  for (let k = 0; k < 18; k++) {
    const px = r() * W, py = r() * W, ang = 0.5 + (r() - 0.5) * 0.8;
    x.filter = 'blur(2px)'; vein(px, py, ang, 300 + r() * 600, 3 + r() * 4, 0.12);
    x.filter = 'none'; vein(px, py, ang, 300 + r() * 600, 0.8 + r() * 1.2, 0.3);
  }
  // Fine joints between the cladding slabs, 1.6 m apart.
  x.fillStyle = 'rgba(128,126,120,0.22)';
  for (const p of [0, W / 2]) { x.fillRect(p, 0, 1, W); x.fillRect(0, p, W, 1); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function lettersTexture(text) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 192;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '500 150px Georgia, "Times New Roman", serif';
  if (x.letterSpacing !== undefined) x.letterSpacing = '24px';
  x.fillText(text, 512, 100);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

export const PEDESTAL_TOP = 6.95;

export function buildPedestal() {
  const DX = 3.6, DZ = 1.85; // the die's half sizes
  const rings = [
    [6.3, 4.1, 0], [6.3, 4.1, 0.28], // first step
    [5.75, 3.55, 0.28], [5.75, 3.55, 0.56], // second step
    // The low socle: a torus at its foot, a plain face, a capping moulding.
    [5.12, 2.87, 0.56], ...arc(0.0, -0.12, 0.56, 0.72, 5.12, 2.87, true), [5.0, 2.75, 1.55],
    ...arc(0.0, 0.08, 1.55, 1.68, 5.0, 2.75, false), [5.08, 2.83, 1.78],
    // The die's base: plinth, torus, cove.
    [DX + 0.4, DZ + 0.4, 1.78], [DX + 0.4, DZ + 0.4, 1.98], ...arc(0.4, 0.2, 1.98, 2.12, DX, DZ, true),
    ...arc(0.2, 0, 2.12, 2.3, DX, DZ, false),
    // The die.
    [DX, DZ, 6.0],
    // The cornice: bed mould, ogee, corona, cyma, then the top slab.
    ...arc(0, 0.12, 6.0, 6.12, DX, DZ, false), ...arc(0.12, 0.28, 6.12, 6.3, DX, DZ, true),
    [DX + 0.45, DZ + 0.45, 6.3], [DX + 0.45, DZ + 0.45, 6.52],
    ...arc(0.45, 0.52, 6.52, 6.62, DX, DZ, true), [DX + 0.3, DZ + 0.3, 6.66],
    [DX + 0.1, DZ + 0.1, 6.66], [DX + 0.1, DZ + 0.1, PEDESTAL_TOP],
  ];
  const map = marbleMap();
  const marble = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.5, metalness: 0 });
  const geos = [rectLathe(rings)];
  // Framed panels on the die: a raised moulding round a field. Long faces:
  // a tall panel above, the name's tablet below; short faces: one panel.
  const frame = (face, u0, u1, y0, y1) => {
    const w = 0.11, d = 0.05;
    const along = face === 0 || face === 2, off = (along ? DZ : DX) + d / 2, sgn = face < 2 ? 1 : -1;
    const bar = (cu, cy, lu, ly) => {
      const b = new THREE.BoxGeometry(along ? lu : d, ly, along ? d : lu);
      if (along) b.translate(cu, cy, sgn * off); else b.translate(sgn * off, cy, cu);
      const uvA = b.attributes.uv, P = b.attributes.position;
      for (let i = 0; i < uvA.count; i++) uvA.setXY(i, (along ? P.getX(i) : P.getZ(i)) / 3.2 + 0.31, P.getY(i) / 3.2);
      const cc = new Float32Array(P.count * 3).fill(0.97);
      b.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      geos.push(b.toNonIndexed());
    };
    bar((u0 + u1) / 2, y1 - w / 2, u1 - u0, w); bar((u0 + u1) / 2, y0 + w / 2, u1 - u0, w);
    bar(u0 + w / 2, (y0 + y1) / 2, w, y1 - y0 - 2 * w); bar(u1 - w / 2, (y0 + y1) / 2, w, y1 - y0 - 2 * w);
  };
  for (const f of [0, 2]) { frame(f, -2.9, 2.9, 3.85, 5.7); frame(f, -1.9, 1.9, 2.55, 3.55); }
  for (const f of [1, 3]) frame(f, -1.3, 1.3, 2.55, 5.7);
  const grp = new THREE.Group();
  const m = new THREE.Mesh(mergeGeometries(geos), marble);
  m.castShadow = m.receiveShadow = true;
  grp.add(m);
  // The king's name in gilt capitals on the long faces' tablets.
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9ae55, metalness: 1, roughness: 0.3, alphaMap: lettersTexture('LOUIS XIV'), alphaTest: 0.5 });
  for (const s of [1, -1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.58), gold);
    p.position.set(0, 3.05, s * (DZ + 0.006));
    if (s < 0) p.rotation.y = Math.PI;
    grp.add(p);
  }
  return grp;
}
