// Car body surfaces, lofted like a real car's: the lower body is a series of
// rounded cross-sections (shoulder line, tuck-under at the sills) whose
// height follows the hood, belt and boot lines, whose width rounds off at
// the corners in plan, and whose underside rises over the wheel arches. The
// greenhouse is a second loft that leans inwards (tumblehome) under a
// crowned roof. Lamps are ribbons laid on the body where it wraps round the
// corners, so they follow the curve like real light clusters.
//
// Car space: x across (left -, right +), y up from the road, z along the
// car (front +L/2).

import * as THREE from 'three';

// Profiles of the everyday shapes on Lyon's streets: a city hatchback, a
// fastback saloon, a low two-seater. Lengths from the front (f) or the rear
// (r): windscreen base (ws), roof front (rf) and back (rb), rear window
// base (rw); heights: belt, nose, boot lid.
export const SHAPES = {
  hatch: { belt: 0.96, nose: 0.77, hood: 0.87, ws: 1.02, rf: 1.74, rb: 0.42, rw: 0.1, boot: 0.96, wheelIn: 0.64, cornerF: 0.62, cornerR: 0.36, tumble: 0.32, insetF: 0.27, insetR: 0.12 },
  sedan: { belt: 0.98, nose: 0.77, hood: 0.87, ws: 1.36, rf: 2.16, rb: 1.24, rw: 0.84, boot: 1.0, wheelIn: 0.86, cornerF: 0.66, cornerR: 0.42, tumble: 0.32, insetF: 0.28, insetR: 0.14 },
  coupe: { belt: 0.82, nose: 0.6, hood: 0.72, ws: 1.62, rf: 2.34, rb: 1.3, rw: 0.56, boot: 0.86, wheelIn: 0.8, cornerF: 0.7, cornerR: 0.46, tumble: 0.38, insetF: 0.3, insetR: 0.16 },
};

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

export function carShape(L, W, H, S, R) {
  const wz = L / 2 - S.wheelIn, arch = R + 0.075;
  const wsZ = L / 2 - S.ws, rfZ = L / 2 - S.rf, rbZ = -L / 2 + S.rb, rwZ = -L / 2 + S.rw;
  // Top of the lower body.
  const yTop = (z) => {
    const f = L / 2 - z, r = z + L / 2;
    if (f < S.ws) {
      const t = clamp01(f / S.ws);
      let y = S.hood + (S.belt - S.hood) * Math.pow(t, 1.6);
      // The nose rolls down into the bumper.
      if (f < 0.34) { const u = 1 - f / 0.34; y -= (S.hood - S.nose) * u * u * u; }
      return y;
    }
    if (r < S.rw) {
      const t = clamp01(r / S.rw);
      let y = S.boot + (S.belt - S.boot) * smooth(t);
      if (r < 0.16) { const u = 1 - r / 0.16; y -= 0.06 * u * u * u; }
      return y;
    }
    return S.belt;
  };
  // Underside: sills, bumpers lifting at the ends, wheel arches.
  const yBot = (z) => {
    const f = L / 2 - z, r = z + L / 2;
    let y = 0.28;
    if (f < 0.4) y += 0.12 * Math.pow(1 - f / 0.4, 2);
    if (r < 0.35) y += 0.1 * Math.pow(1 - r / 0.35, 2);
    for (const c of [wz, -wz]) {
      const d = Math.abs(z - c);
      if (d < arch) y = Math.max(y, R + Math.sqrt(arch * arch - d * d));
    }
    return y;
  };
  // Half width, rounded at the corners in plan.
  const hw = (z) => {
    const f = L / 2 - z, r = z + L / 2;
    let w = W / 2;
    if (f < S.cornerF) { const u = 1 - f / S.cornerF; w -= S.insetF * (1 - Math.sqrt(Math.max(0, 1 - u * u))); }
    if (r < S.cornerR) { const u = 1 - r / S.cornerR; w -= S.insetR * (1 - Math.sqrt(Math.max(0, 1 - u * u))); }
    return w;
  };
  // Shoulder: the widest line, a little under the belt.
  const ySh = (z) => { const b = yBot(z), t = yTop(z); return Math.min(t - 0.05, Math.max(b + 0.05, Math.min(t - 0.16, b + 0.62 * (t - b)))); };
  // Exponents of the rounded section: boxy flanks, rounded hood edges, sills tucked under.
  const NU = 4.5, NL = 3.6;
  const sideX = (z, y) => {
    const b = yBot(z), t = yTop(z), s = ySh(z);
    const v = y >= s ? (y - s) / Math.max(0.01, t - s) : (s - y) / Math.max(0.01, s - b);
    const n = y >= s ? NU : NL;
    return hw(z) * Math.pow(Math.max(0, 1 - Math.pow(clamp01(v), n)), 1 / n);
  };
  // Roof line of the greenhouse.
  const yRoof = (z) => {
    if (z >= rfZ) { const t = clamp01((wsZ - z) / (wsZ - rfZ)); return S.belt + (H - S.belt) * Math.pow(t, 0.72); }
    if (z <= rbZ) { const t = clamp01((z - rwZ) / (rbZ - rwZ)); return S.belt + (H - S.belt) * Math.pow(t, 0.8); }
    const t = (z - rbZ) / (rfZ - rbZ);
    return H + 0.02 * Math.sin(Math.PI * t);
  };
  // Plan bow: the ends are drawn back towards the corners, so the bumpers
  // curve in plan like real ones instead of ending in a flat wall.
  const bowF = S.bowF ?? 0.16, bowR = S.bowR ?? 0.1, blF = 0.75, blR = 0.55;
  const warpZ = (x, z) => {
    const f = L / 2 - z, r = z + L / 2, k = (x / (W / 2)) ** 2;
    if (f < blF) z -= bowF * k * (1 - f / blF) ** 2;
    if (r < blR) z += bowR * k * (1 - r / blR) ** 2;
    return z;
  };
  return { L, W, H, S, R, wz, arch, wsZ, rfZ, rbZ, rwZ, yTop, yBot, hw, ySh, sideX, yRoof, NU, NL, warpZ };
}

// Soft minimum and maximum (k: width of the rounded join, in metres).
const smax = (a, b, k) => (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2;
const smin = (a, b, k) => (a + b - Math.sqrt((a - b) * (a - b) + k * k)) / 2;

// A modern panel van (the shape of the Masters, Jumpers and Transits that
// deliver all over Lyon): a short sloping bonnet, a steep windscreen that
// rounds into a high flat roof, a long straight box and a square rear for
// the doors. Same interface as carShape, so the loft and every decal work.
// Distances from the front (f): end of the bonnet (hoodL), top of the
// windscreen (wsL); heights: top of the front face (nose), base of the
// windscreen (hood), bottom of the side windows (belt).
export function vanShape(L, W, H, R, o = {}) {
  const S = { wheelIn: 0.95, nose: 1.08, hood: 1.24, hoodL: 0.62, wsL: 1.58, belt: 1.2, cornerF: 0.5, insetF: 0.16, cornerR: 0.1, insetR: 0.03, bowF: 0.1, bowR: 0.02, ...o };
  // (A bus sets its rear axle apart: wheelInR.)
  const wz = L / 2 - S.wheelIn, wzR = L / 2 - (S.wheelInR ?? S.wheelIn), arch = R + 0.085;
  const m = (H - S.hood) / (S.wsL - S.hoodL);
  const yTop = (z) => {
    const f = L / 2 - z, r = z + L / 2;
    const bonnet = S.nose + (S.hood - S.nose) * (f / S.hoodL);
    const screen = S.hood + m * (f - S.hoodL);
    let y = smin(smax(bonnet, screen, 0.04), H, 0.16);
    // The front face rolls over into the bonnet; the roof rolls down at the back.
    if (f < 0.1) { const u = 1 - f / 0.1; y -= 0.06 * u * u * u; }
    if (r < 0.07) { const u = 1 - r / 0.07; y -= 0.05 * u * u * u; }
    return y;
  };
  const yBot = (z) => {
    const f = L / 2 - z, r = z + L / 2;
    let y = 0.34;
    if (f < 0.3) y += 0.1 * Math.pow(1 - f / 0.3, 2);
    if (r < 0.25) y += 0.08 * Math.pow(1 - r / 0.25, 2);
    for (const c of [wz, -wzR]) {
      const d = Math.abs(z - c);
      if (d < arch) y = Math.max(y, R + Math.sqrt(arch * arch - d * d));
    }
    return y;
  };
  const hw = (z) => {
    const f = L / 2 - z, r = z + L / 2;
    let w = W / 2;
    if (f < S.cornerF) { const u = 1 - f / S.cornerF; w -= S.insetF * (1 - Math.sqrt(Math.max(0, 1 - u * u))); }
    if (r < S.cornerR) { const u = 1 - r / S.cornerR; w -= S.insetR * (1 - Math.sqrt(Math.max(0, 1 - u * u))); }
    return w;
  };
  // Flat flanks: the rounding is kept to the last few centimetres.
  // (Measured from the sill, not the arches, so the flank stays one flat sheet.)
  // A bus (flat): straight sides from just above the sill (or the arch,
  // which then gets a rolled lip) up to a rounded roof edge.
  const ySh = S.flat ? (z) => yBot(z) + S.flat : (z) => { const t = yTop(z); return t - Math.max(0.3, 0.5 * (t - 0.34)); };
  const NU = 8, NL = 7;
  const sideX = (z, y) => {
    const b = yBot(z), t = yTop(z), s = ySh(z);
    const v = y >= s ? (y - s) / Math.max(0.01, t - s) : (s - y) / Math.max(0.01, s - b);
    const n = y >= s ? NU : NL;
    return hw(z) * Math.pow(Math.max(0, 1 - Math.pow(clamp01(v), n)), 1 / n);
  };
  const blF = 0.6, blR = 0.2;
  const warpZ = (x, z) => {
    const f = L / 2 - z, r = z + L / 2, k = (x / (W / 2)) ** 2;
    if (f < blF) z -= S.bowF * k * (1 - f / blF) ** 2;
    if (r < blR) z += S.bowR * k * (1 - r / blR) ** 2;
    return z;
  };
  const zOf = (f) => L / 2 - f;
  return { L, W, H, S, R, wz, wzR, arch, yTop, yBot, hw, ySh, sideX, NU, NL, warpZ, zOf, wsZ: zOf(S.hoodL), rfZ: zOf(S.wsL), van: true };
}

// Height of the top surface of the body at (x, z) (bonnet, windscreen, roof).
export function topY(C, x, z) {
  const t = C.yTop(z), s = C.ySh(z), w = C.hw(z);
  const u = Math.min(1, Math.abs(x) / w);
  return s + (t - s) * Math.pow(Math.max(0, 1 - Math.pow(u, C.NU)), 1 / C.NU);
}

// A patch on the top of the body between z0 and z1, |x| < halfW(z): a
// windscreen laid on the van's nose.
export function topPatch(C, z0, z1, halfW, lift = 0.008, n = 14, m = 12) {
  const P = [];
  const pt = (i, j) => {
    const z = z0 + (z1 - z0) * (i / n), h = halfW(z), x = -h + (2 * h * j) / m;
    return [x, topY(C, x, z) + lift, C.warpZ(x, z) + lift * 0.6];
  };
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = pt(i, j), b = pt(i, j + 1), c = pt(i + 1, j), d = pt(i + 1, j + 1);
      for (const q of [a, c, b, b, c, d]) P.push(...q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  const nn = g.attributes.normal;
  if (nn.getY(0) + nn.getZ(0) < 0) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) for (const k of ['X', 'Y', 'Z']) { const t = p['get' + k](i + 1); p['set' + k](i + 1, p['get' + k](i + 2)); p['set' + k](i + 2, t); }
    g.computeVertexNormals();
  }
  return g;
}

// A patch on the flank between z0 and z1 whose lower and upper edges are
// functions of z (side windows, door panels).
export function flankPatch(C, z0, z1, yLo, yHi, lift = 0.004, side = 1, n = 16, m = 4) {
  const P = [];
  const pt = (z, t) => {
    const y = yLo(z) + (yHi(z) - yLo(z)) * t;
    const x = side * (C.sideX(z, y) + lift);
    return [x, y, C.warpZ(x, z)];
  };
  for (let k = 0; k < n; k++) {
    const za = z0 + (z1 - z0) * (k / n), zb = z0 + (z1 - z0) * ((k + 1) / n);
    for (let j = 0; j < m; j++) {
      const a = pt(za, j / m), b = pt(zb, j / m), c = pt(za, (j + 1) / m), d = pt(zb, (j + 1) / m);
      for (const q of [a, b, c, b, d, c]) P.push(...q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  return faceOut(g);
}

// A rectangle on the front (or rear) face, x0..x1, y0..y1, following its
// plan curve: van doors, rear windows, grilles off the centre line.
export function facePatch(C, front, x0, x1, y0, y1, lift = 0.006, n = 6) {
  const P = [], z0 = front ? C.L / 2 : -C.L / 2, dz = front ? lift : -lift;
  for (let k = 0; k < n; k++) {
    const xa = x0 + ((x1 - x0) * k) / n, xb = x0 + ((x1 - x0) * (k + 1)) / n;
    const za = C.warpZ(xa, z0) + dz, zb = C.warpZ(xb, z0) + dz;
    const tri = front ? [xa, y0, za, xb, y0, zb, xa, y1, za, xb, y0, zb, xb, y1, zb, xa, y1, za] : [xa, y0, za, xa, y1, za, xb, y0, zb, xb, y0, zb, xa, y1, za, xb, y1, zb];
    P.push(...tri);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}

// Grid of points (rows × cols) to an indexed surface, then smooth normals.
function gridGeometry(rows, cols, P, closeCols = false) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  const idx = [];
  const cc = closeCols ? cols : cols - 1;
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cc; j++) {
      const j2 = (j + 1) % cols;
      const a = i * cols + j, b = i * cols + j2, c = (i + 1) * cols + j, d = (i + 1) * cols + j2;
      idx.push(a, b, c, b, d, c);
    }
  }
  g.setIndex(idx);
  return g;
}

// Lower body: stations from rear to front, each a closed rounded section.
export function loftBody(C, stations = 56, quarter = 10) {
  const { L } = C;
  const P = [];
  const ring = [];
  // Section: bottom centre → +x flank → top centre → -x flank (closed loop).
  const sect = (z) => {
    const b = C.yBot(z), t = C.yTop(z), s = C.ySh(z), w = C.hw(z);
    const pts = [];
    const n = quarter;
    for (let k = 0; k <= n; k++) { // bottom centre to shoulder
      const th = -Math.PI / 2 + (k / n) * Math.PI / 2;
      const c = Math.cos(th), sn = Math.sin(th);
      pts.push([w * Math.pow(Math.abs(c), 2 / C.NL), s - (s - b) * Math.pow(Math.abs(sn), 2 / C.NL)]);
    }
    for (let k = 1; k <= n; k++) { // shoulder to top centre
      const th = (k / n) * Math.PI / 2;
      const c = Math.cos(th), sn = Math.sin(th);
      pts.push([w * Math.pow(Math.abs(c), 2 / C.NU), s + (t - s) * Math.pow(sn, 2 / C.NU)]);
    }
    const out = pts.slice();
    for (let k = pts.length - 2; k >= 1; k--) out.push([-pts[k][0], pts[k][1]]);
    return out;
  };
  let cols = 0;
  for (let i = 0; i < stations; i++) {
    // Denser near the ends, where the shape turns fastest.
    const u = i / (stations - 1);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
    const z = -L / 2 + L * (0.55 * e + 0.45 * u);
    const s = sect(z);
    cols = s.length;
    for (const [x, y] of s) P.push(x, y, C.warpZ(x, z));
    ring.push({ z, s });
  }
  const g = gridGeometry(stations, cols, P, true);
  g.computeVertexNormals();
  // End caps (own vertices: a crease with the flanks).
  const caps = [];
  for (const [end, dir] of [[ring[0], -1], [ring[ring.length - 1], 1]]) {
    const cp = [];
    let cy = 0;
    for (const [, y] of end.s) cy += y;
    cy /= end.s.length;
    const z = end.z, w = (x) => C.warpZ(x, z);
    for (let k = 0; k < end.s.length; k++) {
      const [x0, y0] = end.s[k], [x1, y1] = end.s[(k + 1) % end.s.length];
      const tri = dir > 0 ? [[x0, y0, w(x0)], [x1, y1, w(x1)], [0, cy, z]] : [[x1, y1, w(x1)], [x0, y0, w(x0)], [0, cy, z]];
      for (const p of tri) cp.push(...p);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    // Normals of the curved end face (z = ±L/2 ∓ bow·(x/halfW)²).
    const bow = dir > 0 ? C.S.bowF ?? 0.16 : C.S.bowR ?? 0.1, k2 = 2 * bow / (C.W / 2) ** 2;
    const cn = [];
    for (let v = 0; v < cp.length; v += 3) { const nx = k2 * cp[v], l = Math.hypot(nx, 1); cn.push(nx / l, 0, dir / l); }
    cg.setAttribute('normal', new THREE.Float32BufferAttribute(cn, 3));
    caps.push(cg);
  }
  return [g.toNonIndexed(), ...caps];
}

// Greenhouse: one loft from the rear window base to the windscreen base,
// split quad by quad into glass (windscreen, side and rear windows), paint
// (roof, A and C pillars) and black (B pillar), so pillars and glass share
// one surface like on a real car. `opts`: bZ (B pillar, null for none),
// cZ (rear end of the side windows), aBands / cBands (pillar widths in
// bands of the roof turn).
export function loftGreenhouse(C, opts = {}, stations = 44, n = 8) {
  const { S, wsZ, rwZ, rfZ, rbZ } = C;
  const top = (z) => {
    const yB = C.yTop(z) - 0.05, yR = Math.max(yB + 0.002, C.yRoof(z));
    const xB = C.sideX(z, yB + 0.01) * 0.985;
    const xT = Math.max(0.2, xB - S.tumble * (yR - yB));
    return { yB, yR, xB, xT };
  };
  const sect = (z) => {
    const { yB, yR, xB, xT } = top(z);
    const pts = [[xB, yB]];
    const rr = Math.min(0.12, (yR - yB) * 0.4);
    // Straight flank to the start of the roof bend, then a rounded turn to the crown.
    const xF = xT + (xB - xT) * (rr / Math.max(0.01, yR - yB));
    pts.push([xF, yR - rr]);
    for (let k = 1; k <= n; k++) {
      const a = (k / n) * Math.PI / 2;
      pts.push([xF * Math.pow(Math.max(0, Math.cos(a)), 2 / 2.6), yR - rr + (rr + 0.02) * Math.pow(Math.sin(a), 2 / 2.6)]);
    }
    const res = pts.slice();
    for (let k = pts.length - 2; k >= 0; k--) res.push([-pts[k][0], pts[k][1]]);
    return res;
  };
  const rows = [];
  for (let i = 0; i < stations; i++) {
    const z = rwZ + (wsZ - rwZ) * (i / (stations - 1));
    rows.push({ z, s: sect(z) });
  }
  const cols = rows[0].s.length, mid = n + 1;
  const band = (j) => (j <= mid ? j : 2 * mid - j);
  const aB = opts.aBands ?? 2, cB = opts.cBands ?? 2, bZ = opts.bZ ?? null, cZ = opts.cZ ?? rbZ;
  const out = { glass: [], paint: [], black: [] };
  for (let i = 0; i < stations - 1; i++) {
    const zA = rows[i].z, zB = rows[i + 1].z, zm = (zA + zB) / 2;
    for (let j = 0; j < cols - 1; j++) {
      const b = Math.min(band(j), band(j + 1));
      let kind;
      if (b === 0) {
        // Side windows, cut by the B pillar and closed by the C pillar.
        if (zm < cZ) kind = 'paint';
        else if (bZ !== null && Math.abs(zm - bZ) < 0.045) kind = 'black';
        else kind = 'glass';
      } else if (zm > rfZ) kind = b <= aB ? 'paint' : 'glass'; // windscreen and A pillars
      else if (zm < rbZ) kind = b <= cB ? 'paint' : 'glass'; // rear window and C pillars
      else kind = 'paint'; // roof
      const P = (ii, jj) => [rows[ii].s[jj][0], rows[ii].s[jj][1], rows[ii].z];
      const a = P(i, j), bb = P(i, j + 1), c = P(i + 1, j), d = P(i + 1, j + 1);
      out[kind].push(a, bb, c, bb, d, c);
    }
  }
  const mkGeo = (list) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
    g.computeVertexNormals();
    return g;
  };
  // Smooth normals across the whole greenhouse (computed on the full grid).
  const full = gridGeometry(stations, cols, rows.flatMap((r) => r.s.flatMap(([x, y]) => [x, y, r.z])));
  full.computeVertexNormals();
  const nrm = full.attributes.normal;
  const normalAt = (x, y, z) => {
    // Nearest grid vertex (the quads use exactly the grid's points).
    const i = Math.round(((z - rwZ) / (wsZ - rwZ)) * (stations - 1));
    let best = 0, bd = 1e9;
    for (let j = 0; j < cols; j++) {
      const [px, py] = rows[i].s[j];
      const dd = (px - x) ** 2 + (py - y) ** 2;
      if (dd < bd) { bd = dd; best = j; }
    }
    const k = i * cols + best;
    return [nrm.getX(k), nrm.getY(k), nrm.getZ(k)];
  };
  const res = {};
  for (const kind of ['glass', 'paint', 'black']) {
    const g = mkGeo(out[kind]);
    const p = g.attributes.position, nn = g.attributes.normal;
    for (let v = 0; v < p.count; v++) {
      const q = normalAt(p.getX(v), p.getY(v), p.getZ(v));
      nn.setXYZ(v, q[0], q[1], q[2]);
    }
    res[kind] = g;
  }
  res.top = top;
  return res;
}

// Turns every triangle of a decal laid on the body to face outwards (away
// from the car's vertical centre line).
export function faceOut(g) {
  const p = g.attributes.position;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), N = new THREE.Vector3(), T = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); Cc.fromBufferAttribute(p, i + 2);
    N.subVectors(B, A).cross(T.subVectors(Cc, A));
    const cx = (A.x + B.x + Cc.x) / 3, cz = (A.z + B.z + Cc.z) / 3;
    if (N.x * cx + N.z * cz < 0) {
      for (const k of ['X', 'Y', 'Z']) { const t = p['get' + k](i + 1); p['set' + k](i + 1, p['get' + k](i + 2)); p['set' + k](i + 2, t); }
      const uv = g.attributes.uv;
      if (uv) { const u = uv.getX(i + 1), v = uv.getY(i + 1); uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2)); uv.setXY(i + 2, u, v); }
    }
  }
  g.computeVertexNormals();
  return g;
}

// Black liner inside a wheel arch (the upper half of a short tube).
export function archLiner(C, z, x, width) {
  const r = C.arch - 0.012;
  const g = new THREE.CylinderGeometry(r, r, width, 18, 1, true, 0.02, Math.PI - 0.04);
  g.rotateZ(Math.PI / 2);
  g.translate(x, C.R, z);
  return g;
}

// Plan outline of the body at height y, from the middle of one end round
// the corner and along the side (+x side), as [x, z] points.
function outline(C, y, front) {
  const pts = [];
  const zEnd = front ? C.L / 2 : -C.L / 2;
  const xe = C.sideX(zEnd, y);
  const steps = 10;
  for (let k = 0; k < steps; k++) pts.push([xe * (k / steps), zEnd]);
  const n = 40;
  for (let k = 0; k <= n; k++) {
    const d = (k / n) * 1.2; // 1.2 m of flank
    const z = front ? zEnd - d * d / 1.2 : zEnd + d * d / 1.2;
    pts.push([C.sideX(z, y), z]);
  }
  return pts;
}

function arcPoints(pts, a0, a1, count) {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const res = [];
  for (let k = 0; k <= count; k++) {
    const a = a0 + (a1 - a0) * (k / count);
    let i = 1;
    while (i < acc.length - 1 && acc[i] < a) i++;
    const t = clamp01((a - acc[i - 1]) / Math.max(1e-6, acc[i] - acc[i - 1]));
    const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
    // Outward normal in plan.
    const tx = pts[i][0] - pts[i - 1][0], tz = pts[i][1] - pts[i - 1][1], l = Math.hypot(tx, tz) || 1;
    res.push({ x, z, nx: tz / l, nz: -tx / l, a });
  }
  return res;
}

// A lamp laid on the body round a corner: from arc length a0 to a1 (metres
// from the middle of the end), its lower and upper edges given per end
// (yLo0, yHi0 at a0; yLo1, yHi1 at a1), both sides of the car.
// uv: u along the arc from a0 to a1, v from the lower edge to the upper,
// mapped into uvBox [u0, u1, v0, v1] (lamp textures).
export function cornerLamp(C, front, a0, a1, yLo0, yHi0, yLo1, yHi1, lift = 0.006, count = 14, uvBox = [0, 1, 0, 1]) {
  const P = [], U = [];
  const [u0, u1, v0, v1] = uvBox;
  const lo = outline(C, (yLo0 + yLo1) / 2, front), hi = outline(C, (yHi0 + yHi1) / 2, front);
  const pl = arcPoints(lo, a0, a1, count), ph = arcPoints(hi, a0, a1, count);
  for (const side of [1, -1]) {
    for (let k = 0; k < count; k++) {
      const q = [];
      for (const kk of [k, k + 1]) {
        const t = kk / count;
        const yl = yLo0 + (yLo1 - yLo0) * t, yh = yHi0 + (yHi1 - yHi0) * t;
        const sgn = front ? -1 : 1;
        // nz from the outline points the right way for the front; flip for the rear.
        const L0 = pl[kk], H0 = ph[kk];
        const xl = L0.x + L0.nx * lift * sgn, xh = H0.x + H0.nx * lift * sgn;
        const u = u0 + (u1 - u0) * t;
        q.push([side * xl, yl, C.warpZ(xl, L0.z + L0.nz * lift * sgn), u, v0]);
        q.push([side * xh, yh, C.warpZ(xh, H0.z + H0.nz * lift * sgn), u, v1]);
      }
      const [a, b, c, d] = q;
      const tris = (front ? side > 0 : side < 0) ? [a, c, b, b, c, d] : [a, b, c, b, d, c];
      for (const p of tris) { P.push(p[0], p[1], p[2]); U.push(p[3], p[4]); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return faceOut(g);
}

// A thin strip lying on the flank at station z, from y0 to y1 (door seams).
export function flankSeam(C, z, y0, y1, w = 0.008, lift = 0.003, side = 1, n = 6) {
  const P = [];
  for (let k = 0; k < n; k++) {
    const ya = y0 + (y1 - y0) * (k / n), yb = y0 + (y1 - y0) * ((k + 1) / n);
    const xa = side * (C.sideX(z, ya) + lift), xb = side * (C.sideX(z, yb) + lift);
    const W_ = (x, zz) => C.warpZ(x, zz);
    const a = [xa, ya, W_(xa, z - w / 2)], b = [xa, ya, W_(xa, z + w / 2)], c = [xb, yb, W_(xb, z - w / 2)], d = [xb, yb, W_(xb, z + w / 2)];
    const tris = side > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c];
    for (const p of tris) P.push(...p);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  return faceOut(g);
}

// A strip along the flank at height y, from z0 to z1 (rubbing strips, sills).
// A tall strip is cut into rows so it follows the curve of the flank
// instead of sinking into it.
export function flankLine(C, y, z0, z1, h = 0.03, lift = 0.004, side = 1, n = 16, uv = false, rows = 1) {
  const P = [], U = [];
  for (let r = 0; r < rows; r++) {
    const y0 = y - h / 2 + (h * r) / rows, y1 = y - h / 2 + (h * (r + 1)) / rows;
    for (let k = 0; k < n; k++) {
      const za = z0 + (z1 - z0) * (k / n), zb = z0 + (z1 - z0) * ((k + 1) / n);
      const xa0 = side * (C.sideX(za, y0) + lift), xa1 = side * (C.sideX(za, y1) + lift);
      const xb0 = side * (C.sideX(zb, y0) + lift), xb1 = side * (C.sideX(zb, y1) + lift);
      const a = [xa0, y0, C.warpZ(xa0, za)], b = [xb0, y0, C.warpZ(xb0, zb)], c = [xa1, y1, C.warpZ(xa1, za)], d = [xb1, y1, C.warpZ(xb1, zb)];
      const tris = side > 0 ? [a, b, c, b, d, c] : [a, c, b, b, c, d];
      for (const p of tris) P.push(...p);
      if (uv) {
        // u runs front to back as read from that side, v bottom to top.
        const ua = side > 0 ? 1 - k / n : k / n, ub = side > 0 ? 1 - (k + 1) / n : (k + 1) / n;
        const va = r / rows, vb = (r + 1) / rows;
        const uvs = { a: [ua, va], b: [ub, va], c: [ua, vb], d: [ub, vb] };
        const names = side > 0 ? ['a', 'b', 'c', 'b', 'd', 'c'] : ['a', 'c', 'b', 'b', 'c', 'd'];
        for (const nm of names) U.push(...uvs[nm]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return faceOut(g);
}

// A band across the front (or rear) face at height y, following its plan
// curve: grilles, intakes, light bars.
export function faceBand(C, front, y, halfW, h, lift = 0.006, n = 12, uvBox = null) {
  const P = [], U = [], z0 = front ? C.L / 2 : -C.L / 2, dz = front ? lift : -lift;
  for (let k = 0; k < n; k++) {
    const xa = -halfW + (2 * halfW * k) / n, xb = -halfW + (2 * halfW * (k + 1)) / n;
    const za = C.warpZ(xa, z0) + dz, zb = C.warpZ(xb, z0) + dz;
    P.push(xa, y - h / 2, za, xb, y - h / 2, zb, xa, y + h / 2, za, xb, y - h / 2, zb, xb, y + h / 2, zb, xa, y + h / 2, za);
    if (uvBox) {
      const [u0, u1, v0, v1] = uvBox, ua = u0 + ((u1 - u0) * k) / n, ub = u0 + ((u1 - u0) * (k + 1)) / n;
      U.push(ua, v0, ub, v0, ua, v1, ub, v0, ub, v1, ua, v1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  if (uvBox) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return faceOut(g);
}

// Soft dark patch under a car: the ground the body keeps out of the sky.
let SHADOW_TEX = null;
export function contactShadow(L, W) {
  if (!SHADOW_TEX) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const x = c.getContext('2d');
    const img = x.createImageData(64, 128);
    for (let j = 0; j < 128; j++) {
      for (let i = 0; i < 64; i++) {
        const u = Math.abs(i - 31.5) / 32, v = Math.abs(j - 63.5) / 64;
        const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
        const a = Math.pow(clamp01((1 - d) / 0.35), 1.6);
        const k = (j * 64 + i) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = 0;
        img.data[k + 3] = Math.round(a * 255);
      }
    }
    x.putImageData(img, 0, 0);
    SHADOW_TEX = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.5, L + 0.6), new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.012;
  m.renderOrder = 1;
  m.userData.noAO = true;
  m.userData.noBatch = true;
  return m;
}
