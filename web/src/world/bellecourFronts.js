// The real shops and house numbers of place Bellecour and its streets
// (osmBellecour.json, © OpenStreetMap contributors, ODbL;
// bellecourNumbers.json, Base Adresse Nationale, Licence Ouverte 2.0; see
// tools/city/web_bellecour.py), on the matching side of the game's square
// and streets, in their real order and at their real spacing. The game's
// blocks are not the real ones, so each side is mapped as a whole:
//   - the east and west sides of the square: the real front from one end to
//     the other runs over the game's front; on the east the game's rue de la
//     Barre is left out (the real one leaves the square at its corner), on
//     the west the game's street across stands for rue Paul Lintier;
//   - the south side: the real streets that leave it (Boissac, Victor-Hugo)
//     fall on the game's own;
//   - rue de la Barre, square to Rhône, its Cour du Midi on the game's ring
//     road; the first block of rue Boissac, Victor-Hugo and la Charité, to
//     the game's road at the end of the district.
// The shops keep their real widths; realShops.js builds their fronts and
// entrances.js the doors and numbers of the buildings, like those of the
// slice. Street plates at the corners.

import shops from './osmBellecour.json';
import addr from './bellecourNumbers.json';


// The runs of the square's ground-floor walls on one side: [a0, a1] along
// the side's axis (z on the east and west, x on the south), in order.
function runsOf(world, [nx, nz], plane, lo, hi) {
  const spans = [];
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
  // Which ends are street corners: not cut at the span's end, not at an
  // alley's mouth (a gap under 10 m to the next run).
  const kept = runs.filter(([a0, a1]) => Math.min(a1, hi) - Math.max(a0, lo) > 3);
  return kept.map(([a0, a1], i) => Object.assign([Math.max(a0, lo), Math.min(a1, hi)], {
    ends: [a0 >= lo && !(i > 0 && a0 - kept[i - 1][1] < 10), a1 <= hi && !(i + 1 < kept.length && kept[i + 1][0] - a1 < 10)],
  }));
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
  if (!P || !d) return { fronts: [], numbers: [], plates: [], memorials: [] };
  const mid = (r) => (r[0] + r[1]) / 2, ring = world.ring, quai = world.quai.inner;
  // Each side: the walls' outward normal, their plane, the stretch of the
  // game's street (along x or z, away from the square or north to south,
  // west to east), the name on its plates and where the game's street
  // across it stands for the real one (via).
  const sq = 'Place Bellecour', down = [d.SOUTH_ST[1], d.SOUTH_ROAD[0]];
  const sides = {
    E: { n: [-1, 0], plane: d.EAST_ST[1] + (d.EAST_WALK || 3.5), span: [P.z0, P.z1], name: sq },
    W: { n: [1, 0], plane: d.WEST_ST[0] - 3.5, span: [P.z0, P.z1], name: sq, via: mid(d.BARRE) },
    S: { n: [0, -1], plane: d.SOUTH_ST[1] + 3.5, span: [d.WEST_ST[0] - 8, d.EAST_ST[1]], name: sq },
    'Barre:L': { n: [0, 1], plane: d.BARRE[0] - 3.5, span: [d.EAST_ST[1], quai], via: (world.core.x1 + ring.x1) / 2 },
    'Barre:R': { n: [0, -1], plane: d.BARRE[1] + 3.5, span: [d.EAST_ST[1], quai], via: (world.core.x1 + ring.x1) / 2 },
  };
  // The game's street across the west side stands for rue Paul Lintier:
  // only its corner plates.
  for (const [k, n, z] of [['L', 1, d.BARRE[0] - 3.5], ['R', -1, d.BARRE[1] + 3.5]]) {
    sides[`Lintier:${k}`] = { n: [0, n], plane: z, span: [-quai, d.WEST_ST[0]], name: shops.sides.W.viaName };
  }
  for (const [key, st] of [['Hugo', d.HUGO], ['Charite', d.CHARITE], ['Boissac', d.COMTE]]) {
    sides[`${key}:L`] = { n: [-1, 0], plane: st[1] + 3.5, span: down };
    sides[`${key}:R`] = { n: [1, 0], plane: st[0] - 3.5, span: down };
  }
  const fronts = [], numbers = [], plates = [], memorials = [];
  for (const [s, S] of Object.entries(sides)) {
    const runs = runsOf(world, S.n, S.plane, S.span[0], S.span[1]);
    if (!runs.length) continue;
    const [nx, nz] = S.n, tx = nz, tz = -nx;
    const at = (a) => (nx ? { x: S.plane, z: a } : { x: a, z: S.plane });
    const real = shops.sides[s];
    // Plates at the street corners, on the string course.
    for (const run of runs) {
      for (const [a, into, end] of [[run[0], 1, run.ends[0]], [run[1], -1, run.ends[1]]]) {
        if (end) plates.push({ t: S.name || real.name, ...at(a), nx, nz, ix: nx ? 0 : into, iz: nx ? into : 0, L: run[1] - run[0] });
      }
    }
    if (!real) continue;
    const A = along(runs), [e0, e1] = real.ends;
    // Real place along the side -> effective length along the game's runs.
    let pts = [[e0, 0], [e1, A.L]];
    if (s === 'S') pts = [[e0, A.eff(mid(d.WEST_ST))], [-74, A.eff(mid(d.COMTE))], [-1, A.eff(mid(d.HUGO))], [e1, A.eff(mid(d.EAST_ST))]];
    else if (real.via != null && S.via != null) pts = [[e0, 0], [real.via, A.eff(S.via)], [e1, A.L]];
    // The side's axis runs north to south or west to east; its tangent may not.
    const sign = (nx ? tz : tx) > 0 ? 1 : -1;
    // The game's own shops on this side (World.storySpots): the real ones
    // make room, moving on along the wall.
    const busy = (world.storySpots || []).filter((p) => Math.abs((nx ? p.x : p.z) - S.plane) < 8)
      .map((p) => { const a = nx ? p.z : p.x; return [a - p.w / 2 - 0.5, a + p.w / 2 + 0.5]; });
    let prev = -Infinity;
    for (const f of shops.fronts.filter((o) => o.s === s)) {
      const { a: ac, run } = A.back(interp(pts, f.c));
      let a0 = Math.max(ac - f.w / 2, run[0] + 0.4, prev + 0.3), a1 = Math.min(a0 + f.w, run[1] - 0.4);
      if (a1 - a0 < f.w) a0 = Math.max(run[0] + 0.4, prev + 0.3, a1 - f.w);
      for (const [b0, b1] of busy) {
        if (a1 > b0 && a0 < b1) { a0 = Math.max(a0, b1 + 0.3); a1 = Math.min(a0 + f.w, run[1] - 0.4); }
      }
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
    // The memorial plaques, their real inscriptions (entrances.js finds
    // them bare wall).
    for (const o of (shops.memorials || []).filter((q) => q.s === s)) {
      const { a, run } = A.back(interp(pts, o.r));
      const r0 = sign > 0 ? run[0] - a : a - run[1], r1 = sign > 0 ? run[1] - a : a - run[0];
      memorials.push({ t: o.t, m: o.m, pole: !!o.p, ...at(a), nx, nz, r0, r1 });
    }
  }
  return { fronts, numbers, plates, memorials };
}

// Placed once per world, when its ground floor is known.
export function bellecourOf(world) {
  if (!world.bellecourFronts) world.bellecourFronts = placeBellecour(world);
  return world.bellecourFronts;
}
