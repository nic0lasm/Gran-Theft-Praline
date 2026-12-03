// The real way the streets round place Bellecour are driven, from the
// Métropole's road data (voirie.json: troncons, couloirs_bus,
// amenagements_cyclables), checked against OpenStreetMap's one-way ways at
// the traffic lights:
// - north side (Place Bellecour, on from rue de la Barre and on to rue
//   Colonel Chambonnet): one way, westbound; a bus lane (4.2 m) kept apart
//   by a concrete strip (bourrelet), one lane for the cars, a cycle track on
//   each side (each way its own);
// - south side (on from rue Antoine de Saint-Exupéry, on to place Antonin
//   Poncet): one way, eastbound; two lanes, a cycle lane, a bus lane (3.3 m)
//   along the south kerb, the motorbike bay against it;
// - east side: cars northbound only, a bus lane each way (4.5 m northbound
//   on the east, 4.1 m southbound against the traffic, by the square), both
//   open to bicycles;
// - west side: cars northbound only; the buses go south on their own
//   roadway, on the square's side;
// - rue Paul Lintier: one way towards the square; rue Boissac: one way away
//   from it; both with bicycles allowed the other way.
// The game's streets are wider than the real ones (14 m, 20 m north of the
// square where the slice's own carriageway runs alongside; the real ones 7
// to 10 m between kerbs): the lanes keep their order across the street and
// their real widths, the general lanes take what is left (past two, a
// hatched strip). world.lanes holds them: the traffic keeps to its lane and
// to the way, the road markings, stop lines and the bus strips follow them.

import * as THREE from 'three';
import { T } from './grid.js';

// The lanes across each street, from its low edge (north edge of an
// east-west street, west edge of a north-south one) to its high edge. w:
// width (m); fill: the general lanes, sharing what is left (at most max
// lanes of lw m; past that, a hatched strip). dir: +1 towards +x or +z, -1
// the other way. who: car (cars and buses), bus, bike, gap (a concrete
// strip), strip (no traffic). line: the marking on the lane's high edge
// (strip: a concrete strip).
const STREETS = {
  north: [
    { w: 1.8, dir: -1, who: 'bike', line: 'solid' },
    { w: 4.2, dir: -1, who: 'bus', line: 'strip' },
    { w: 0.3, who: 'gap' },
    { fill: true, dir: -1, who: 'car', max: 2, lw: 4, line: 'solid' },
    { w: 1.8, dir: 1, who: 'bike' },
  ],
  south: [
    { fill: true, dir: 1, who: 'car', max: 2, lw: 3.6, line: 'dashBike' },
    { w: 1.5, dir: 1, who: 'bike', line: 'solid' },
    { w: 3.3, dir: 1, who: 'bus', line: 'thin' },
    { w: 2.2, dir: 0, who: 'strip' },
  ],
  east: [
    { w: 4.1, dir: 1, who: 'bus', bike: true, line: 'solid' },
    { fill: true, dir: -1, who: 'car', max: 1, lw: 6, line: 'solid' },
    { w: 4.5, dir: -1, who: 'bus', bike: true },
  ],
  west: [
    { fill: true, dir: -1, who: 'car', contra: true, max: 1, lw: 7, line: 'strip' },
    { w: 0.3, who: 'gap' },
    { w: 7, dir: 1, who: 'bus' },
  ],
  lintier: [
    { w: 4.5, dir: -1, who: 'bike', contra: true },
    { fill: true, dir: 1, who: 'car', max: 1, lw: 8 },
  ],
  boissac: [
    { fill: true, dir: 1, who: 'car', max: 1, lw: 7 },
    { w: 3.5, dir: -1, who: 'bike', contra: true },
  ],
};

// The lanes of a street W m wide, as [{c0, c1, ...}] from C0.
function layout(parts, C0, W) {
  const F = parts.find((p) => p.fill);
  const rest = W - parts.reduce((s, p) => s + (p.w || 0), 0);
  let n = 1;
  while (n < F.max && rest / (n + 1) >= 3) n++;
  const lw = Math.min(rest / n, F.lw);
  const hatch = rest - n * lw > 0.5 ? rest - n * lw : 0;
  const out = [];
  let c = C0;
  for (const p of parts) {
    if (!p.fill) {
      if (p.who !== 'gap') out.push({ ...p, c0: c, c1: c + p.w });
      c += p.w;
      continue;
    }
    const w = hatch ? lw : rest / n;
    for (let k = 0; k < n; k++) {
      out.push({ ...p, c0: c, c1: c + w, line: k < n - 1 ? 'dash' : hatch ? 'solid' : p.line, contra: p.contra && k === 0 });
      c += w;
    }
    if (hatch) { out.push({ who: 'strip', dir: 0, hatch: true, c0: c, c1: c + hatch, line: p.line }); c += hatch; }
  }
  return out;
}

export function planLanes(world) {
  const P = world.plaza, D = world.district, ring = world.ring, g = world.grid;
  const find = (f) => (world.roadRects || []).find(f);
  const pick = {
    north: find((r) => Math.abs(r.z1 - ring.z1) < 0.01 && r.z1 - r.z0 < 15 && r.x1 - r.x0 > 400),
    south: find((r) => Math.abs(r.z0 - D.SOUTH_ST[0]) < 0.01 && r.x1 - r.x0 > 400),
    east: find((r) => r.x0 === D.EAST_ST[0] && r.x1 === D.EAST_ST[1]),
    west: find((r) => r.x0 === D.WEST_ST[0] && r.x1 === D.WEST_ST[1]),
    lintier: find((r) => Math.abs(r.z0 - D.BARRE[0]) < 0.01 && r.x1 <= P.x0),
    boissac: find((r) => r.x0 === D.COMTE[0] && r.x1 === D.COMTE[1]),
  };
  const road = (x, z) => g.type(x, z) === T.ROAD;
  const out = [];
  for (const [name, r] of Object.entries(pick)) {
    if (!r) continue;
    const axis = r.x1 - r.x0 >= r.z1 - r.z0 ? 'x' : 'z';
    const A0 = axis === 'x' ? r.x0 : r.z0, A1 = axis === 'x' ? r.x1 : r.z1;
    const C0 = axis === 'x' ? r.z0 : r.x0, C1 = axis === 'x' ? r.z1 : r.x1;
    const P2 = (a, c) => (axis === 'x' ? [a, c] : [c, a]);
    const on = (a, c) => road(...P2(a, c));
    // The street's real kerbs every metre (the slice's own carriageway can
    // run alongside: north of the square it is 20 m wide), null where a
    // street leaves it.
    const smp = [];
    for (let a = A0 + 0.5; a < A1; a += 1) {
      let lo = C0, hi = C1;
      while (lo > C0 - 12 && on(a, lo - 0.25)) lo -= 0.25;
      while (hi < C1 + 12 && on(a, hi + 0.25)) hi += 0.25;
      // (The kerb in the grid lies within a cell of the street's edge.)
      if (lo > C0 - 1.01) lo = C0;
      if (hi < C1 + 1.01) hi = C1;
      smp.push(lo <= C0 - 11.9 || hi >= C1 + 11.9 ? null : { a, lo, hi });
    }
    // Stretches of one width; the openings between are shared out.
    const segs = [];
    for (const m of smp) {
      if (!m) continue;
      const S = segs[segs.length - 1];
      if (S && m.a - S.b < 30 && Math.abs(m.lo - S.lo) < 0.6 && Math.abs(m.hi - S.hi) < 0.6) S.b = m.a + 0.5;
      else segs.push({ a: m.a - 0.5, b: m.a + 0.5, lo: m.lo, hi: m.hi });
    }
    // (A few metres of another width are the mouth of a side street.)
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].b - segs[i].a < 25) segs.splice(i, 1);
    segs.forEach((S, i) => {
      S.a0 = i === 0 ? A0 : (segs[i - 1].b + S.a) / 2;
      S.a1 = i === segs.length - 1 ? A1 : (S.b + segs[i + 1].a) / 2;
    });
    for (const sg of segs) {
      if (sg.a1 - sg.a0 < 4) continue;
      const lanes = layout(STREETS[name], sg.lo, sg.hi - sg.lo);
      // Openings: where a street leaves this one, on either side.
      const open = [];
      let run = null;
      for (let a = sg.a0 + 0.5; a < sg.a1; a += 1) {
        const o = on(a, sg.lo - 1.5) || on(a, sg.hi + 1.5);
        if (o && !run) { run = [a - 0.5, a + 0.5]; open.push(run); } else if (o) run[1] = a + 0.5;
        else run = null;
      }
      const [x0, z0] = P2(sg.a0, sg.lo), [x1, z1] = P2(sg.a1, sg.hi);
      out.push({ name, x0, z0, x1, z1, axis, A0: sg.a0, A1: sg.a1, C0: sg.lo, C1: sg.hi, lanes, open });
    }
  }
  world.lanes = out;
  return out;
}

// The lane street a point is on, with the way of travel along it (+1/-1),
// when (fx, fz) runs along that street (not across it at a junction).
export function laneStreet(world, x, z, fx, fz) {
  const L = world.lanes;
  if (!L) return null;
  for (const S of L) {
    if (x < S.x0 || x > S.x1 || z < S.z0 || z > S.z1) continue;
    const f = S.axis === 'x' ? fx : fz;
    if (Math.abs(f) < 0.7 * Math.hypot(fx, fz)) continue;
    return { S, dir: f > 0 ? 1 : -1, c: S.axis === 'x' ? z : x };
  }
  return null;
}

const canUse = (l, bus) => l.who === 'car' || (bus && l.who === 'bus');

// Whether a vehicle may drive that way there (true off the lane streets).
export function wayAllowed(world, x, z, fx, fz, bus) {
  const h = laneStreet(world, x, z, fx, fz);
  if (!h) return true;
  return h.S.lanes.some((l) => l.dir === h.dir && canUse(l, bus));
}

// The lane a vehicle keeps to: buses to theirs, cars to one of theirs (pick
// 0..1 chooses among several). Returns { S, lane, c (its middle), dir,
// right (+1 when the lane's high edge is on the driver's right) } or null.
export function laneFor(world, x, z, fx, fz, bus, pick = 0.5) {
  const h = laneStreet(world, x, z, fx, fz);
  if (!h) return null;
  let ok = h.S.lanes.filter((l) => l.dir === h.dir && (bus ? l.who === 'bus' : l.who === 'car'));
  if (!ok.length && bus) ok = h.S.lanes.filter((l) => l.dir === h.dir && l.who === 'car');
  if (!ok.length) return null;
  const lane = ok[Math.min(ok.length - 1, Math.floor(pick * ok.length))];
  // The driver's right, across the street: (-fz, fx).
  const r = h.S.axis === 'x' ? Math.sign(h.dir) : -Math.sign(h.dir);
  return { S: h.S, lane, c: (lane.c0 + lane.c1) / 2, cur: h.c, dir: h.dir, right: r };
}

// The stretch across the street that a stop line spans for the traffic
// going (dx, dz) there: its lanes that way. null off the lane streets;
// [] when nothing goes that way.
export function stopSpan(world, x, z, dx, dz) {
  const h = laneStreet(world, x, z, dx, dz);
  if (!h) return null;
  const ls = h.S.lanes.filter((l) => l.dir === h.dir);
  if (!ls.length) return [];
  return [Math.min(...ls.map((l) => l.c0)), Math.max(...ls.map((l) => l.c1))];
}

// Where markings stop along a street: its openings (and the zebras and
// stop lines beside them), the real crossings' zebras.
function cuts(world, S) {
  const out = S.open.map(([a, b]) => [a - 6.8, b + 6.8]);
  for (const s of world.extraSignals || []) {
    if ((s.axis === 'x') !== (S.axis === 'x')) continue;
    const c = S.axis === 'x' ? s.z : s.x;
    if (c < S.C0 - 4 || c > S.C1 + 4) continue;
    const dx = -Math.sin(s.ry), dz = -Math.cos(s.ry);
    const a = (S.axis === 'x' ? s.x - dx * 1.5 : s.z - dz * 1.5);
    out.push([a - 3.6, a + 3.6]);
  }
  out.sort((p, q) => p[0] - q[0]);
  return out;
}
function spans(cut, A0, A1) {
  const out = [];
  let a = A0;
  for (const [p, q] of cut) {
    if (q <= a) continue;
    if (p > a) out.push([a, Math.min(p, A1)]);
    a = Math.max(a, q);
    if (a >= A1) break;
  }
  if (a < A1) out.push([a, A1]);
  return out.filter(([p, q]) => q - p > 1);
}

// The lines between lanes and the hatched strips, added to the road
// markings (flat(x0, z0, x1, z1) paints a rectangle, quad([[x, z] x 4])
// any four-sided patch).
export function laneLines(world, flat, quad) {
  for (const S of world.lanes || []) {
    const cut = cuts(world, S);
    const R = (a0, a1, c0, c1) => (S.axis === 'x' ? flat(a0, c0, a1, c1) : flat(c0, a0, c1, a1));
    const Q = (pts) => quad(pts.map(([a, c]) => (S.axis === 'x' ? [a, c] : [c, a])));
    for (const l of S.lanes) {
      if (l.hatch) {
        // Stripes at 45 degrees, 0.5 m wide every 3 m.
        const w = l.c1 - l.c0 - 0.4;
        for (const [p, q] of spans(cut, S.A0, S.A1)) {
          for (let a = p + 1; a + 0.5 + w < q - 1; a += 3) Q([[a, l.c0 + 0.2], [a + 0.5, l.c0 + 0.2], [a + 0.5 + w, l.c1 - 0.2], [a + w, l.c1 - 0.2]]);
        }
      }
      if (!l.line || l.line === 'strip') continue;
      const c = l.c1;
      const w = l.line === 'solid' ? 0.2 : l.line === 'thin' ? 0.12 : 0.15;
      // Dashes: lanes 3 m on 10 m; a cycle lane's edge 3 m on 1.33 m.
      const [on, off] = l.line === 'dash' ? [3, 10] : l.line === 'dashBike' ? [3, 1.33] : [0, 0];
      for (const [p, q] of spans(cut, S.A0, S.A1)) {
        if (!on) { R(p + 0.5, q - 0.5, c - w / 2, c + w / 2); continue; }
        for (let a = p + 1; a + on < q; a += on + off) R(a, a + on, c - w / 2, c + w / 2);
      }
    }
  }
}

// The painted words and symbols (BUS, bicycles, arrows) and the concrete
// strips between lanes. Two meshes.
export function buildLaneMarks(world) {
  const L = world.lanes;
  if (!L || !L.length) return null;
  // Atlas: four 128 x 512 cells, each symbol upright as its driver reads it
  // (its foot towards the driver), drawn stretched along the way like the paint.
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const x = cv.getContext('2d');
  const tmp = document.createElement('canvas');
  const cell = (i, w, h, draw) => {
    tmp.width = w; tmp.height = h;
    const t = tmp.getContext('2d');
    t.clearRect(0, 0, w, h);
    t.fillStyle = '#fff'; t.strokeStyle = '#fff';
    draw(t, w, h);
    x.drawImage(tmp, i * 128 + 4, 4, 120, 504);
  };
  cell(0, 220, 100, (t, w, h) => {
    t.font = 'bold 104px "Arial Narrow", Arial, sans-serif';
    t.textAlign = 'center'; t.textBaseline = 'middle';
    t.fillText('BUS', w / 2, h / 2 + 4);
  });
  cell(1, 200, 118, (t) => {
    // A bicycle side on, as the French cycle-lane marking.
    t.lineWidth = 11; t.lineCap = 'round'; t.lineJoin = 'round';
    t.beginPath(); t.arc(45, 74, 36, 0, Math.PI * 2); t.stroke();
    t.beginPath(); t.arc(155, 74, 36, 0, Math.PI * 2); t.stroke();
    t.beginPath();
    t.moveTo(45, 74); t.lineTo(82, 34); t.lineTo(134, 34); t.lineTo(100, 74); t.closePath();
    t.moveTo(100, 74); t.lineTo(76, 18); t.moveTo(62, 18); t.lineTo(92, 18);
    t.moveTo(134, 34); t.lineTo(155, 74); t.moveTo(130, 22); t.lineTo(150, 14);
    t.stroke();
  });
  cell(2, 60, 400, (t) => {
    t.beginPath();
    t.moveTo(30, 0); t.lineTo(60, 120); t.lineTo(40, 120); t.lineTo(40, 400); t.lineTo(20, 400); t.lineTo(20, 120); t.lineTo(0, 120); t.closePath();
    t.fill();
  });
  // Worn: speckles of the asphalt through the paint.
  const img = x.getImageData(0, 0, 512, 512), d = img.data;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < d.length; i += 4) {
    const v = 175 + rnd() * 80;
    d[i] = d[i + 1] = v; d[i + 2] = v - 4;
    if (rnd() < 0.05) d[i + 3] = Math.min(d[i + 3], 90);
  }
  x.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const pos = [], uv = [], nor = [];
  const Y = 0.019;
  // A symbol: its centre (a along the street, c across), its way (dir),
  // its size across (w) and along (l), atlas cell i.
  const sym = (S, a, c, dir, w, l, i) => {
    const f = S.axis === 'x' ? [dir, 0] : [0, dir];
    const rgt = [-f[1], f[0]];
    const [cx, cz] = S.axis === 'x' ? [a, c] : [c, a];
    const P = (u, v) => [cx + rgt[0] * (u - 0.5) * w + f[0] * (v - 0.5) * l, Y, cz + rgt[1] * (u - 0.5) * w + f[1] * (v - 0.5) * l];
    const U = (u) => (i * 128 + 4 + u * 120) / 512, V = (v) => (4 + v * 504) / 512;
    let q = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const p = q.map(([u, v]) => P(u, v));
    // Facing up: counter-clockwise seen from above.
    const cr = (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]);
    if (cr < 0) q = [q[0], q[3], q[2], q[1]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [u, v] = q[k];
      pos.push(...P(u, v)); uv.push(U(u), V(v)); nor.push(0, 1, 0);
    }
  };
  // The concrete strips (bourrelets): a rounded hump, 0.3 m by 0.1 m.
  const prof = [[-0.15, 0], [-0.13, 0.055], [-0.085, 0.088], [0, 0.1], [0.085, 0.088], [0.13, 0.055], [0.15, 0]];
  const bp = [], bn = [];
  const strip = (S, a0, a1, c) => {
    const at = (a, cc, y) => (S.axis === 'x' ? [a, y, cc] : [cc, y, a]);
    for (let k = 0; k + 1 < prof.length; k++) {
      const [c0, y0] = prof[k], [c1, y1] = prof[k + 1];
      const nx = -(y1 - y0), ny = c1 - c0, nl = Math.hypot(nx, ny);
      const n = S.axis === 'x' ? [0, ny / nl, nx / nl] : [nx / nl, ny / nl, 0];
      const q = [at(a0, c + c0, y0), at(a1, c + c0, y0), at(a1, c + c1, y1), at(a0, c + c1, y1)];
      // Wound to face along their own normal.
      const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
      const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const ord = fn[0] * n[0] + fn[1] * n[1] + fn[2] * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const i of ord) { bp.push(...q[i]); bn.push(...n); }
    }
    // Rounded ends: a sloped cap.
    for (const [ae, s] of [[a0, -1], [a1, 1]]) {
      const tip = at(ae + s * 0.25, c, 0);
      for (let k = 0; k + 1 < prof.length; k++) {
        const t = [at(ae, c + prof[k][0], prof[k][1]), at(ae, c + prof[k + 1][0], prof[k + 1][1]), tip];
        const e1 = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], e2 = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]];
        let fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const out = S.axis === 'x' ? [s, 0.6, 0] : [0, 0.6, s];
        const tri = fn[0] * out[0] + fn[1] * out[1] + fn[2] * out[2] >= 0 ? [0, 1, 2] : [0, 2, 1];
        const fl = Math.hypot(...fn) || 1;
        fn = fn.map((v) => v / fl);
        if (fn[0] * out[0] + fn[1] * out[1] + fn[2] * out[2] < 0) fn = fn.map((v) => -v);
        for (const i of tri) { bp.push(...t[i]); bn.push(...fn); }
      }
    }
  };

  for (const S of L) {
    const cut = cuts(world, S);
    const runs = spans(cut, S.A0, S.A1);
    for (const l of S.lanes) {
      const mid = (l.c0 + l.c1) / 2;
      if (l.line === 'strip') {
        for (const [p, q] of spans(S.open.map(([a, b]) => [a - 14, b + 14]), S.A0, S.A1)) if (q - p > 6) strip(S, p + 0.3, q - 0.3, l.c1 + 0.15);
      }
      for (const [p, q] of runs) {
        const len = q - p;
        if (len < 8) continue;
        // From where the lane's traffic comes in: s(a) is the distance
        // travelled since the start of the run.
        const at = (s) => (l.dir >= 0 ? p + s : q - s);
        if (l.who === 'bus') {
          for (let s = 6; s + 4 < len; s += 46) {
            sym(S, at(s + 1.3), mid, l.dir, 1.5, 2.6, 0);
            if (l.bike && s + 7 < len) sym(S, at(s + 5), mid, l.dir, 0.95, 1.7, 1);
          }
        } else if (l.who === 'bike' && l.dir !== 0) {
          // Cycle track and lane, or bicycles allowed the other way (along
          // the kerb on their right).
          const c = l.contra ? (l.dir * (S.axis === 'x' ? 1 : -1) > 0 ? l.c1 - 0.9 : l.c0 + 0.9) : mid;
          for (let s = 4; s + 3.4 < len; s += l.contra ? 52 : 40) {
            sym(S, at(s + 0.85), c, l.dir, 0.9, 1.7, 1);
            sym(S, at(s + 2.7), c, l.dir, 0.32, 1.1, 2);
          }
        } else if (l.who === 'car') {
          // A straight arrow 16 m before the end of the run; on a long run
          // another halfway.
          if (len > 30) sym(S, at(len - 18), mid, l.dir, 0.65, 3.6, 2);
          if (len > 110) sym(S, at(len / 2), mid, l.dir, 0.65, 3.6, 2);
          if (l.contra) {
            const c = l.dir * (S.axis === 'x' ? 1 : -1) > 0 ? l.c0 + 0.9 : l.c1 - 0.9;
            for (let s = 8; s + 3.4 < len; s += 52) {
              sym(S, at(len - s - 0.85), c, -l.dir, 0.9, 1.7, 1);
              sym(S, at(len - s - 2.7), c, -l.dir, 0.32, 1.1, 2);
            }
          }
        }
      }
    }
  }
  const group = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // (Blended, not alpha-tested: thin strokes would vanish in the far mips.)
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xd2d2cc, roughness: 0.7, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.userData.noAO = true;
  m.renderOrder = -1;
  group.add(m);
  if (bp.length) {
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    g2.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3));
    const sm = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ color: 0xc4c3bd, roughness: 0.85 }));
    sm.receiveShadow = true;
    sm.castShadow = true;
    group.add(sm);
  }
  world.scene.add(group);
  return group;
}
