// The real shops and house numbers of place Bellecour (osmBellecour.json,
// © OpenStreetMap contributors, ODbL; bellecourNumbers.json, Base Adresse
// Nationale, Licence Ouverte 2.0; see tools/city/web_bellecour.py), on the
// matching side of the game's square, in their real order and at their real
// spacing. The game's blocks are not the real ones, so each side is mapped
// as a whole: on the east and west sides, the real front from one end to
// the other runs over the game's front, the rue de la Barre left out (the
// real one leaves the square at its corner); on the south side, the real
// streets that leave the square (Boissac, Victor-Hugo) fall on the game's
// own. The shops keep their real widths; realShops.js builds their fronts
// and entrances.js the doors and numbers of the buildings, like those of
// the slice. Street plates "Place Bellecour" at the ends of each front.

import shops from './osmBellecour.json';
import addr from './bellecourNumbers.json';

const FACE = { E: [-1, 0], W: [1, 0], S: [0, -1] };

// The runs of the square's ground-floor walls on one side: [a0, a1] along
// the side's axis (z on the east and west, x on the south), in order.
function runsOf(world, side, plane, lo, hi) {
  const [nx, nz] = FACE[side], spans = [];
  for (const { poly, n } of world.sliceGround || []) {
    const l = Math.hypot(n.x, n.z) || 1;
    if (n.x / l * nx + n.z / l * nz < 0.99) continue;
    if (Math.abs((nx ? poly[0].x : poly[0].z) - plane) > 0.3) continue;
    let a0 = Infinity, a1 = -Infinity;
    for (const v of poly) { const a = nx ? v.z : v.x; a0 = Math.min(a0, a); a1 = Math.max(a1, a); }
    spans.push([a0, a1]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  const runs = [];
  for (const [a0, a1] of spans) {
    const r = runs[runs.length - 1];
    if (r && a0 <= r[1] + 0.3) r[1] = Math.max(r[1], a1);
    else runs.push([a0, a1]);
  }
  // (an end cut at the square's corner is no corner of the street)
  return runs.filter(([a0, a1]) => Math.min(a1, hi) - Math.max(a0, lo) > 3)
    .map(([a0, a1]) => Object.assign([Math.max(a0, lo), Math.min(a1, hi)], { ends: [a0 >= lo, a1 <= hi] }));
}

// Effective length along the runs (the gaps between them left out), and back.
function along(runs) {
  const starts = [];
  let L = 0;
  for (const [a0, a1] of runs) { starts.push(L); L += a1 - a0; }
  const eff = (a) => {
    for (let i = runs.length - 1; i >= 0; i--) if (a >= runs[i][0]) return starts[i] + Math.min(a, runs[i][1]) - runs[i][0];
    return 0;
  };
  const back = (e) => {
    for (let i = runs.length - 1; i >= 0; i--) if (e >= starts[i]) return { a: runs[i][0] + Math.min(e - starts[i], runs[i][1] - runs[i][0]), run: runs[i] };
    return { a: runs[0][0], run: runs[0] };
  };
  return { L, eff, back };
}

// Piecewise linear through [[x, y], ...] (x increasing), straight on past the ends.
function interp(pts, x) {
  let i = 1;
  while (i < pts.length - 1 && x > pts[i][0]) i++;
  const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
  return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
}

export function placeBellecour(world) {
  const P = world.plaza, d = world.district;
  if (!P || !d) return { fronts: [], numbers: [], plates: [] };
  const mid = (r) => (r[0] + r[1]) / 2;
  const sides = {
    E: { plane: d.EAST_ST[1] + 3.5, lo: P.z0, hi: P.z1 },
    W: { plane: d.WEST_ST[0] - 3.5, lo: P.z0, hi: P.z1 },
    S: { plane: d.SOUTH_ST[1] + 3.5, lo: d.WEST_ST[0] - 8, hi: d.EAST_ST[1] },
  };
  const fronts = [], numbers = [], plates = [];
  for (const [s, S] of Object.entries(sides)) {
    const runs = runsOf(world, s, S.plane, S.lo, S.hi);
    if (!runs.length) continue;
    const A = along(runs), [e0, e1] = shops.sides[s].ends;
    // Real place along the side -> effective length along the game's runs.
    const pts = s === 'S'
      ? [[e0, A.eff(mid(d.WEST_ST))], [-74, A.eff(mid(d.COMTE))], [-1, A.eff(mid(d.HUGO))], [e1, A.eff(mid(d.EAST_ST))]]
      : [[e0, 0], [e1, A.L]];
    const [nx, nz] = FACE[s], tx = nz, tz = -nx;
    // The side's axis runs north to south or west to east; its tangent may not.
    const sign = (nx ? tz : tx) > 0 ? 1 : -1;
    const at = (a) => (nx ? { x: S.plane, z: a } : { x: a, z: S.plane });
    let prev = -Infinity;
    for (const f of shops.fronts.filter((o) => o.s === s)) {
      const { a: ac, run } = A.back(interp(pts, f.c));
      let a0 = Math.max(ac - f.w / 2, run[0] + 0.4, prev + 0.3), a1 = Math.min(a0 + f.w, run[1] - 0.4);
      if (a1 - a0 < f.w) a0 = Math.max(run[0] + 0.4, prev + 0.3, a1 - f.w);
      if (a1 - a0 < 2.4) continue;
      prev = a1;
      const c = (a0 + a1) / 2, w = a1 - a0, half = w / 2 - 0.8;
      const { n, k, g, b, h, t } = f;
      const e = Math.max(-half, Math.min(half, (f.r - f.c) * sign));
      fronts.push({ n, k, g, b, ...(h ? { h } : {}), ...(t != null ? { t } : {}), ...at(c), nx, nz, w: +w.toFixed(2), e: +e.toFixed(2) });
    }
    for (const o of addr.numbers.filter((q) => q.s === s)) {
      const { a, run } = A.back(interp(pts, o.r));
      const r0 = sign > 0 ? run[0] - a : a - run[1], r1 = sign > 0 ? run[1] - a : a - run[0];
      numbers.push({ n: o.n, ...at(a), nx, nz, r0, r1 });
    }
    // Plates at the street corners, on the string course.
    for (const run of runs) {
      for (const [a, into, end] of [[run[0], 1, run.ends[0]], [run[1], -1, run.ends[1]]]) {
        if (end) plates.push({ t: 'Place Bellecour', ...at(a), nx, nz, ix: nx ? 0 : into, iz: nx ? into : 0, L: run[1] - run[0] });
      }
    }
  }
  return { fronts, numbers, plates };
}

// Placed once per world, when its ground floor is known.
export function bellecourOf(world) {
  if (!world.bellecourFronts) world.bellecourFronts = placeBellecour(world);
  return world.bellecourFronts;
}
