// The bridges the 2023 photomesh draws too poorly for bridgeFaces.js, rebuilt
// from their real structure (bridgeBeams.json, with its sources): pont
// Gallieni's steel girders on their concrete piers, pont Kitchener-Marchand's
// concrete portal frame, pont Maréchal-Juin's prestressed beam of variable
// depth, the red steel truss of the Homme de la Roche footbridge. Their
// spans and piers are where the photomesh's side views put them, the beam's
// depth and colours as the street pictures show them. Laid under the game's
// deck (riverScene.js keeps it, with its parapets and lamps).

import * as THREE from 'three';
import meta from './bridgeBeams.json';

// tools/city frame -> the game's.
const SLICE = { x: -166.55, z: -36.35 };

const off = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sansponts');

// The rebuilt bridges, by name (farCity.json).
export const BEAMS = new Map(off ? [] : Object.entries(meta).filter(([id]) => !id.startsWith('_')).map(([id, b]) => [b.name, { id, ...b }]));

const srgb = (c, k = 1) => new THREE.Color().setRGB(...c.map((v) => Math.min(1, (v * k) / 255)), THREE.SRGBColorSpace);

// Geometry in the bridge's frame: l along its axis, w across, y up from the
// deck's top. A small mesh builder with vertex colours (weathering).
class Shape {
  constructor(b, y0) {
    const f = b.frame;
    this.cx = f.cx + SLICE.x; this.cz = f.cz + SLICE.z; this.ax = f.ax; this.az = f.az; this.y0 = y0;
    this.pos = []; this.col = []; this.uv = [];
  }
  // Frame -> game.
  p(l, y, w) { return [this.cx + this.ax * l - this.az * w, this.y0 + y, this.cz + this.az * l + this.ax * w]; }
  // A quad strip between two rows of frame points [l, y, w] (same count),
  // facing `out` (frame vector [dl, dy, dw]); tint(l, y) the shade.
  strip(top, bot, out, tint) {
    const n = top.length;
    const a0 = this.p(...top[0]), b0 = this.p(...bot[0]), a1 = this.p(...top[1]);
    // (which winding faces out: the normal of a0, b0, a1 against `out` in the game frame)
    const u = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]], v = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
    const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const og = [this.ax * out[0] - this.az * out[2], out[1], this.az * out[0] + this.ax * out[2]];
    const flip = nrm[0] * og[0] + nrm[1] * og[1] + nrm[2] * og[2] < 0;
    for (let i = 0; i < n - 1; i++) {
      const q = [top[i], bot[i], top[i + 1], bot[i + 1]];
      const tri = flip ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 2, 1, 3];
      for (const k of tri) {
        const [l, y, w] = q[k];
        this.pos.push(...this.p(l, y, w));
        const t = tint ? tint(l, y, w) : 1;
        this.col.push(t, t, t);
        this.uv.push((l + w) / 4, y / 4);
      }
    }
  }
  // A box in the frame: centre (l, y, w), sizes along, up, across.
  box(l, y, w, sl, sy, sw, tint = 1) {
    const g = new THREE.BoxGeometry(sl, sy, sw).toNonIndexed();
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      this.pos.push(...this.p(l + P.getX(i), y + P.getY(i), w + P.getZ(i)));
      const t = typeof tint === 'function' ? tint(l + P.getX(i), y + P.getY(i)) : tint;
      this.col.push(t, t, t);
      this.uv.push((P.getX(i) + P.getZ(i)) / 4, P.getY(i) / 4);
    }
    g.dispose();
  }
  // A bar from frame point a to b, square section s.
  bar(a, b, s, tint = 1) {
    const A = new THREE.Vector3(...this.p(...a)), B = new THREE.Vector3(...this.p(...b));
    const len = A.distanceTo(B);
    const g = new THREE.BoxGeometry(s, len, s).toNonIndexed();
    const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { this.pos.push(P.getX(i), P.getY(i), P.getZ(i)); this.col.push(tint, tint, tint); this.uv.push(0, 0); }
    g.dispose();
  }
  // A wall pier with rounded noses: centre l, thickness t along the axis,
  // across from w0 to w1, from y bottom to y top.
  // (rect: square ends, chamfered 0.3 m)
  pier(l, t, w0, w1, yb, yt, tint, rect = false) {
    const r = t / 2, s = new THREE.Shape();
    if (rect) {
      const c = 0.3;
      s.moveTo(w0 + c, -r); s.lineTo(w1 - c, -r); s.lineTo(w1, -r + c); s.lineTo(w1, r - c); s.lineTo(w1 - c, r);
      s.lineTo(w0 + c, r); s.lineTo(w0, r - c); s.lineTo(w0, -r + c); s.closePath();
    } else {
      s.moveTo(w0 + r, -r); s.lineTo(w1 - r, -r); s.absarc(w1 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
      s.lineTo(w0 + r, r); s.absarc(w0 + r, 0, r, Math.PI / 2, Math.PI * 1.5, false);
    }
    const g = new THREE.ExtrudeGeometry(s, { depth: yt - yb, bevelEnabled: false, curveSegments: 8 }).toNonIndexed();
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      // (shape x = across, shape y = along, extrusion = up)
      const w = P.getX(i), dl = P.getY(i), y = yb + P.getZ(i);
      this.pos.push(...this.p(l + dl, y, w));
      const k = tint(y);
      this.col.push(k, k, k);
      this.uv.push((w + dl) / 4, y / 4);
    }
    g.dispose();
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

// Concrete and paint, a little noise in their shade.
function material(c, o = {}) {
  return new THREE.MeshStandardMaterial({ color: srgb(c), vertexColors: true, roughness: 0.88, ...o });
}

// Grime: darker in streaks under the edge beam (rain off the deck), darker
// near the water on the piers, a few broad stains.
const hash = (x) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };
function streaks(l, y) {
  const s = hash(Math.floor(l * 1.3)) * 0.12 + hash(Math.floor(l * 0.31) + 7) * 0.08;
  return 1 - s * Math.min(1, Math.max(0, -y) / 2.5);
}

// The beam's depth under the road at l (frame), for a bridge of piers.
function depthAt(b, l) {
  const [d0, d1] = b.depth;
  let dp = Infinity;
  for (const s of b.piers) dp = Math.min(dp, Math.abs(l - s));
  const k = Math.max(0, 1 - dp / b.haunch);
  return d0 + (d1 - d0) * k * k;
}

// Builds one bridge under its deck (top: the deck's height), returns its
// meshes (added to `group`).
export function buildBeamBridge(group, b, top, waterY) {
  const f = b.frame, out = [];
  const L0 = f.l0, L1 = f.l1, W0 = f.w0, W1 = f.w1;
  if (b.kind === 'treillis') return truss(group, b, top, waterY);
  const S = new Shape(b, top), E = new Shape(b, top), P = new Shape(b, top);
  const step = 1;
  const ls = [];
  for (let l = L0; l < L1; l += step) ls.push(l);
  ls.push(L1);
  const e = b.edge, ins = b.inset;
  for (const [w, side] of [[W0, -1], [W1, 1]]) {
    const wi = w - side * ins;
    // The edge beam: its face along the road, its underside back to the web.
    E.strip(ls.map((l) => [l, 0, w]), ls.map((l) => [l, -e, w]), [0, 0, side], (l, y) => (y < -0.4 ? 0.93 : 1) * (0.97 + 0.05 * hash(Math.floor(l / 6))));
    E.strip(ls.map((l) => [l, -e, w]), ls.map((l) => [l, -e, wi]), [0, -1, 0], () => 0.7);
    // The web, from under the edge beam down to the soffit.
    S.strip(ls.map((l) => [l, -e, wi]), ls.map((l) => [l, -depthAt(b, l), wi]), [0, 0, side], streaks);
  }
  // The soffit between the webs.
  S.strip(ls.map((l) => [l, -depthAt(b, l), W0 + ins]), ls.map((l) => [l, -depthAt(b, l), W1 - ins]), [0, -1, 0], () => 0.62);
  // The ends against the banks.
  for (const [l, dir] of [[L0, -1], [L1, 1]]) {
    const d = depthAt(b, l);
    S.strip([[l, -e, W0 + ins], [l, -e, W1 - ins]], [[l, -d, W0 + ins], [l, -d, W1 - ins]], [dir, 0, 0], () => 0.8);
  }
  // Steel: stiffeners on the webs every few metres and a bottom flange.
  if (b.stiffeners) {
    for (const [w, side] of [[W0, -1], [W1, 1]]) {
      const wi = w - side * ins;
      for (let l = L0 + 1; l < L1 - 0.5; l += b.stiffeners) {
        const d = depthAt(b, l);
        S.box(l, -(e + d) / 2, wi + side * 0.06, 0.04, d - e, 0.12, 0.92);
      }
      for (let i = 0; i < ls.length - 1; i++) {
        const l = (ls[i] + ls[i + 1]) / 2, d = depthAt(b, l);
        S.box(l, -d + 0.03, wi + side * 0.1, ls[i + 1] - ls[i] + 0.02, 0.06, 0.5, 0.85);
      }
    }
  }
  // The piers.
  {
    for (const s of b.piers) {
      const d = depthAt(b, s);
      const tint = (y) => (y < waterY + 1.2 ? 0.62 : 0.94 + 0.04 * hash(Math.floor(y)));
      const pw0 = W0 + ins - 0.6, pw1 = W1 - ins + 0.6, rect = b.pierShape === 'rect';
      if (b.split) {
        // (two shafts under the two halves of the deck, a gap between)
        const m = (pw0 + pw1) / 2;
        P.pier(s, b.pierT, pw0, m - b.split / 2, waterY - 2, -d + 0.02, tint, rect);
        P.pier(s, b.pierT, m + b.split / 2, pw1, waterY - 2, -d + 0.02, tint, rect);
      } else P.pier(s, b.pierT, pw0, pw1, waterY - 2, -d + 0.02, tint, rect);
      // (the bearings' plinth under the beam)
      P.box(s, -d - 0.15, (W0 + W1) / 2, b.pierT + 0.4, 0.3, W1 - W0 - 2 * ins + 1.6, 0.85);
    }
  }
  const mats = { web: material(b.web, b.kind === 'acier' ? { roughness: 0.6, metalness: 0.15 } : {}), edge: material(b.edgeColour), pier: material(b.pier) };
  for (const [sh, m] of [[S, mats.web], [E, mats.edge], [P, mats.pier]]) {
    if (!sh.pos.length) continue;
    const mesh = new THREE.Mesh(sh.geometry(), m);
    mesh.name = b.id;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    out.push(mesh);
  }
  return out;
}

// The Homme de la Roche footbridge: two Warren trusses deeper at mid-span
// (their top chord bowed up), cross girders and stringers under its
// wooden deck (the game's, riverScene.js).
function truss(group, b, top, waterY) {
  const f = b.frame, T = b.truss, [e0, e1] = b.ends;
  const S = new Shape(b, top);
  const span = e1 - e0, mid = (e0 + e1) / 2;
  const hAt = (l) => {
    const u = Math.max(-1, Math.min(1, (l - mid) / (span / 2)));
    return T.h0 + (T.h1 - T.h0) * (1 - u * u);
  };
  const n = Math.max(2, Math.round(span / T.panel));
  const pl = span / n;
  for (const w of [f.w0 + 0.12, f.w1 - 0.12]) {
    // Chords.
    const bot = [], tp = [];
    for (let i = 0; i <= n; i++) bot.push([e0 + i * pl, 0.1, w]);
    for (let i = 0; i < n; i++) { const l = e0 + (i + 0.5) * pl; tp.push([l, hAt(l), w]); }
    for (let i = 0; i < n; i++) S.bar(bot[i], bot[i + 1], 0.32);
    for (let i = 0; i < n - 1; i++) S.bar(tp[i], tp[i + 1], 0.26);
    // Warren diagonals, end posts.
    for (let i = 0; i < n; i++) { S.bar(bot[i], tp[i], 0.16); S.bar(tp[i], bot[i + 1], 0.16); }
    S.bar(bot[0], [e0, T.h0, w], 0.22); S.bar(bot[n], [e1, T.h0, w], 0.22);
    S.bar([e0, T.h0, w], tp[0], 0.22); S.bar([e1, T.h0, w], tp[n - 1], 0.22);
    // (a hand rail at 1.05 m along the inside of the truss)
    S.bar([e0, 1.05, w - Math.sign(w) * 0.2], [e1, 1.05, w - Math.sign(w) * 0.2], 0.06);
  }
  // Cross girders and the deck's stringers under the planks.
  for (let i = 0; i <= n; i++) S.box(e0 + i * pl, -0.25, (f.w0 + f.w1) / 2, 0.2, 0.4, f.w1 - f.w0, 0.85);
  for (const w of [f.w0 + 0.12, f.w1 - 0.12]) S.box(mid, -0.3, w, span, 0.6, 0.3, 0.9);
  const out = [];
  for (const [sh, m] of [[S, material(b.web, { roughness: 0.55, metalness: 0.2 })]]) {
    const mesh = new THREE.Mesh(sh.geometry(), m);
    mesh.name = b.id;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    out.push(mesh);
  }
  return out;
}

// The footprints of their piers in the water (game frame), for the boats'
// and the bodies' hulls (riverScene.js layout.piers).
export function beamPierRings() {
  const out = [];
  for (const b of BEAMS.values()) {
    if (!b.piers.length) continue;
    const sh = new Shape(b, 0), f = b.frame, w0 = f.w0 + b.inset - 0.6, w1 = f.w1 - b.inset + 0.6, t = b.pierT / 2;
    for (const l of b.piers) out.push([[l - t, w0], [l + t, w0], [l + t, w1], [l - t, w1]].map(([a, w]) => { const p = sh.p(a, 0, w); return [p[0], p[2]]; }));
  }
  return out;
}

// How far under the road the lowest of its beam (a truss: its cross girders).
export function beamSoffit(b) {
  return b.kind === 'treillis' ? 0.45 : Math.max(...b.depth);
}

// All of them, under their decks: deckTop(name) the game's deck height.
export function buildBeamBridges(world, deckTop, waterY) {
  if (!BEAMS.size) return null;
  const group = new THREE.Group();
  group.name = 'ponts reconstruits';
  for (const b of BEAMS.values()) buildBeamBridge(group, b, deckTop(b.name), waterY);
  world.scene.add(group);
  group.updateMatrixWorld(true);
  return group;
}

