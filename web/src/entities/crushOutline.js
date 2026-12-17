// The outline of a car as its crashes left it. A crash folds the metal
// (carModels.crush, crushSide, crushRoof: Vehicle.crushF / crushR,
// sideCrush, roofCrush), and what the car touches the world with must fold
// with it: the nose folded back half a metre against a wall rests against
// that wall, two wrecks that met head on stand bonnet to bonnet, the trunk
// a car wrapped itself round sits in the fold of its doors, a car lying on
// its flattened roof lies that much lower. Before, the car met the world
// with the box of a new car, and a crushed nose stood half a metre short
// of the wall it had struck.
//
// crushBoxes(v) gives the boxes (car's own frame: x across, +x the left,
// y up, z forward) that make up the body: the lower body in slices along
// the car where a flank is pushed in, the folded ends in strips across it,
// the cabin and the raked windscreen in strips under a crushed roof, the
// bonnet's leading edge drawn back with the fold. The physics engine builds
// the car's collision shape from them (physics.crushedShape); the game's
// own contacts on foot (Vehicle.contains, the player and people pushed
// out) use the lower body. Null for a car that is whole.

import { crushDepth, roofDepth, fieldAt } from './carModels.js';

// (the folded metal lies 0.88-1.12 of the depth back: the box stops just
// short of most of it)
const K_END = 0.92;
// (a flank pushed in: all of it at the waist, a little less at the sill)
const K_SIDE = 0.85;
const SLICE = 0.3; // m along the car, where a flank is pushed in
const STRIPS = 6; // across a folded end

export function crushed(v) {
  return !!(v.crushF || v.crushR || v.sideCrush || v.roofCrush);
}

// The two flank edges at z (local), f the share of the intrusion.
export function flankAt(v, z, f = K_SIDE, out = [0, 0]) {
  const S = v.sideCrush, hw = v.halfW;
  if (!S) { out[0] = -hw; out[1] = hw; return out; }
  const ip = fieldAt(S, S.I[1], z), im = fieldAt(S, S.I[-1], z), b = fieldAt(S, S.B, z);
  // (the struck flank in by the intrusion, the far one out by a twentieth,
  // the whole section bent across by B)
  out[0] = -hw + f * im - 0.05 * ip + b;
  out[1] = hw - f * ip + 0.05 * im + b;
  return out;
}

// How far an end reaches at lateral x (sgn 1 the nose, -1 the tail).
// (never short of the tyres: the fold stops about where they start, and
// the wheel itself stands proud of it, what the car meets there first)
export function endAt(v, sgn, x) {
  const c = sgn > 0 ? v.crushF : v.crushR;
  return c ? endAt2(v, sgn, c, x) : v.halfL;
}

// How far the tyres reach at that end (+ a little: the wheels of the
// engine are cast downwards, a wheel touching a wall would climb it).
// (between the wheels, x nearer the middle than the tyres, nothing: a post
// struck square in the middle goes in between them)
export function tyreEnd(v, sgn, x = v.halfW) {
  let wz = 0, wx = 0;
  for (const w of v.wheels || []) {
    if (!w.parent) continue;
    const z = w.parent.position.z * sgn;
    if (z > wz) wz = z;
    wx = Math.max(wx, Math.abs(w.parent.position.x));
  }
  if (wz <= 0 || Math.abs(x) < wx - 0.25) return 0;
  return Math.min(v.halfL, wz + (v.wheelR || 0.3) + 0.06);
}

function maxDepth(v, sgn) {
  if (!(sgn > 0 ? v.crushF : v.crushR)) return 0;
  const W = v.halfW;
  let m = 0;
  for (let i = 0; i <= 12; i++) m = Math.max(m, v.halfL - endAt(v, sgn, -W + (2 * W * i) / 12));
  return m;
}

export function crushBoxes(v) {
  if (!crushed(v)) return null;
  const d = v.def, hw = v.halfW, hl = v.halfL, H = d.hgt, W = hw;
  const van = !!d.van;
  const lo = van ? 0.3 : 0.28;
  const T = v.roofCrush, span = H - (v.beltY || H * 0.5), cap = span * 0.7;
  // (the roof panel goes down 0.9-1.1 of the depth, rippled)
  const drop = (x) => (T ? Math.min(cap, roofDepth(T, x, W)) * 0.88 : 0);
  // (a van is one box up to its roof: the roof comes down over all of it)
  let top = van ? H : H * 0.55;
  if (van && T) top = H - Math.min(drop(-W), drop(0), drop(W));
  const waist = H * 0.55;
  const boxes = [];
  const box = (x, y, z, hx, hy, hz, rx = 0, r = 0.05) => {
    if (hx < 0.02 || hy < 0.02 || hz < 0.02) return;
    boxes.push({ x, y, z, hx, hy, hz, rx, r: Math.min(r, 0.9 * Math.min(hx, hy, hz)), lower: y < waist });
  };
  const yc = (lo + top) / 2, hy = (top - lo) / 2;
  // The lower body between the folded ends.
  const mF = maxDepth(v, 1), mR = maxDepth(v, -1);
  const zF0 = hl - mF, zR0 = -hl + mR;
  const e = [0, 0];
  if (v.sideCrush) {
    // (in slices along the car, the slices that come out alike merged)
    const n = Math.max(1, Math.ceil((zF0 - zR0) / SLICE));
    let run = null;
    const flush = () => { if (run) box((run.a + run.b) / 2, yc, (run.z0 + run.z1) / 2, (run.b - run.a) / 2, hy, (run.z1 - run.z0) / 2); run = null; };
    for (let i = 0; i < n; i++) {
      const z0 = zR0 + ((zF0 - zR0) * i) / n, z1 = zR0 + ((zF0 - zR0) * (i + 1)) / n;
      flankAt(v, (z0 + z1) / 2, K_SIDE, e);
      if (run && Math.abs(run.a - e[0]) < 0.02 && Math.abs(run.b - e[1]) < 0.02) { run.z1 = z1; continue; }
      flush();
      run = { a: e[0], b: e[1], z0, z1 };
    }
    flush();
  } else box(0, yc, (zF0 + zR0) / 2, hw, hy, (zF0 - zR0) / 2, 0, 0.08);
  // The folded ends: strips across the car, each as far as the metal there.
  for (const sgn of [1, -1]) {
    const c = sgn > 0 ? v.crushF : v.crushR, m = sgn > 0 ? mF : mR;
    if (!c || m < 0.02) continue;
    const z0 = sgn * (hl - m);
    flankAt(v, sgn * (hl - m / 2), K_SIDE, e);
    for (let i = 0; i < STRIPS; i++) {
      const a = e[0] + ((e[1] - e[0]) * i) / STRIPS, b = e[0] + ((e[1] - e[0]) * (i + 1)) / STRIPS;
      const z1 = sgn * endAt(v, sgn, (a + b) / 2);
      const len = Math.abs(z1 - z0);
      if (len < 0.03) continue;
      box((a + b) / 2, yc, (z0 + z1) / 2, (b - a) / 2, hy, len / 2);
    }
  }
  if (van) return boxes;
  // The cabin behind its raked windscreen (as physics.carShape), narrowed
  // where a flank is pushed in deep enough to reach it, lowered in strips
  // under a crushed roof.
  const cab = (d.cabin ? d.cabin[0] : 0.5) * hl, off = (d.cabin ? d.cabin[1] : 0) * hl;
  const zf = -off + cab, zb = -off - cab, a = 0.62;
  let np = 0, nm = 0;
  if (v.sideCrush) {
    const S = v.sideCrush;
    for (let z = zb; z <= zf; z += 0.2) {
      np = Math.max(np, 0.7 * fieldAt(S, S.I[1], z) - 0.1 * hw);
      nm = Math.max(nm, 0.7 * fieldAt(S, S.I[-1], z) - 0.1 * hw);
    }
  }
  const xa = -hw * 0.9 + nm, xb = hw * 0.9 - np;
  const ns = T ? 3 : 1;
  for (let i = 0; i < ns; i++) {
    const a0 = xa + ((xb - xa) * i) / ns, a1 = xa + ((xb - xa) * (i + 1)) / ns;
    const Ht = H - Math.min(drop(a0), drop(a1));
    if (Ht - waist < 0.1) continue;
    const L = (Ht - waist) / Math.sin(a), zt = zf - L * Math.cos(a);
    const xc = (a0 + a1) / 2, hx = (a1 - a0) / 2;
    if (zt - zb > 0.2) box(xc, (waist + Ht) / 2, (zt + zb) / 2, hx, (Ht - waist) / 2, (zt - zb) / 2, 0, 0.08);
    box(xc, waist + (L / 2) * Math.sin(a) - 0.04, zf - (L / 2) * Math.cos(a), hx, 0.06, L / 2, a, 0.03);
  }
  // The bonnet's leading edge, tipped back (it stands 0.11 m proud of the
  // whole car's box: the bumper), drawn back with the fold: never past the
  // folded metal anywhere across, or the wall meets its slope and the car
  // pitches up it.
  let front = hl + 0.11;
  if (v.crushF) for (let i = 0; i <= 8; i++) front = Math.min(front, endAt(v, 1, -W + (2 * W * i) / 8));
  flankAt(v, front - 0.33, K_SIDE, e);
  box((e[0] + e[1]) / 2, waist - 0.12, front - 0.33, ((e[1] - e[0]) / 2) * 0.98, 0.14, 0.3, -0.55, 0.05);
  return boxes;
}

// Is the local point (x, z) inside the crushed lower body, grown by r?
// (the boxes from crushBoxes, kept on the car until its crush changes)
export function insideCrushed(v, x, z, r) {
  const bx = outlineOf(v);
  for (const b of bx) {
    if (!b.lower || b.rx) continue;
    if (Math.abs(x - b.x) <= b.hx + r && Math.abs(z - b.z) <= b.hz + r) return true;
  }
  return false;
}

// The boxes for the car's crush as it is now (cached on it).
export function outlineOf(v) {
  const o = v._outline;
  if (o && o.F === v.crushF && o.R === v.crushR && o.S === v.sideCrush && o.T === v.roofCrush) return o.boxes;
  const boxes = crushBoxes(v) || [];
  v._outline = { F: v.crushF, R: v.crushR, S: v.sideCrush, T: v.roofCrush, boxes };
  return boxes;
}

// How far a car with that fold `c` at that end goes on past where its
// whole end first touched: a post goes into the fold's trough, as deep as
// it is; a wall (square, or at the slant the fold leans to: the deeper
// side met it first) is met again by the first part of the folded end to
// reach it, the tyres standing proud where the fold stops short of them.
function room(v, sgn, c) {
  if (!c) return 0;
  const W = v.halfW, L = v.halfL;
  let dm = 0;
  for (let i = 0; i <= 12; i++) dm = Math.max(dm, crushDepth(c, -W + (2 * W * i) / 12, W));
  if (c.post) return L - endAt2(v, sgn, c, c.x0);
  let m = 1e9;
  for (let i = 0; i <= 12; i++) {
    const xi = -W + (2 * W * i) / 12;
    m = Math.min(m, (dm - crushDepth(c, xi, W)) * K_END + L - endAt2(v, sgn, c, xi));
  }
  return Math.max(0, m);
}
function endAt2(v, sgn, c, x) {
  return Math.max(tyreEnd(v, sgn, x), v.halfL - crushDepth(c, x, v.halfW) * K_END);
}

// How far the car goes on into the room a new fold has made (its own
// frame, x across, z forward), from the crush `was` (F, R, S as they were)
// to the crush it has now: the deepest new fold of each end, the deepest
// new push of each flank (the car carried towards what struck it).
export function travelOf(v, was) {
  const W = v.halfW;
  let z = 0, x = 0;
  for (const sgn of [1, -1]) {
    const now = sgn > 0 ? v.crushF : v.crushR, old = was ? (sgn > 0 ? was.F : was.R) : null;
    if (!now || now === old) continue;
    z += sgn * Math.max(0, room(v, sgn, now) - room(v, sgn, old));
  }
  const S = v.sideCrush, O = was ? was.S : null;
  if (S && S !== O) {
    for (const sd of [1, -1]) {
      let m = 0;
      for (let i = 0; i < S.n; i++) m = Math.max(m, S.I[sd][i] - (O ? O.I[sd][i] : 0));
      x += sd * m * K_SIDE;
    }
  }
  return { x, z };
}
