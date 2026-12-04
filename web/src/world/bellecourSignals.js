// The real traffic lights on the streets round place Bellecour
// (osmBellecourPlace.json signals: one per pole, from OpenStreetMap). Each
// pole keeps its place along the street, relative to the square's edges,
// and stands just past the kerb on the right of the cars it stops (the
// game's streets are wider than the real ones); on a one-way street the pole
// of the left kerb (l) stands on that kerb, facing the same cars. A pole
// whose street the game
// does not have (a side street the procedural layout leaves out) is left
// out. The lights of the crossings close together share one cycle, the two
// ways of a junction alternate. streetFurniture.js builds them, with their
// zebras, in place of its own lights round the square (world.realZone, where
// the real street furniture of bellecourStreet.js stands in place of the
// procedural one too).

import { T } from './grid.js';

export function planSignals(world, at, signals = []) {
  const g = world.grid, P = world.plaza;
  const road = (x, z) => g.type(x, z) === T.ROAD;
  const out = [];
  for (const sg of signals) {
    const p = at(sg), dx = Math.sin(sg.r), dz = Math.cos(sg.r), rx = -dz, rz = dx; // the cars' way, their right
    const R = (k) => ({ x: p.x + rx * k, z: p.z + rz * k });
    const onRoad = (k) => { const q = R(k); return road(q.x, q.z); };
    // The street across the cars' way, from the pole's mapped place.
    let q = null;
    if (onRoad(0)) q = 0;
    else {
      for (let k = 0.5; k <= 12 && q === null; k += 0.5) {
        if (onRoad(-k)) q = -k;
        else if (onRoad(k)) q = k;
      }
    }
    if (q === null) continue;
    let a = q, b = q;
    while (b - q < 26 && onRoad(b + 0.25)) b += 0.25;
    while (q - a < 26 && onRoad(a - 0.25)) a -= 0.25;
    if (b - a < 4 || b - a > 24) continue;
    // It must run along the cars' way (not a street across it).
    const m = R((a + b) / 2);
    if (!road(m.x + dx * 8, m.z + dz * 8) || !road(m.x - dx * 8, m.z - dz * 8)) continue;
    const s = sg.l ? R(a - 0.85) : R(b + 0.85), t = g.type(s.x, s.z);
    if (t === T.ROAD || t === T.BUILD || t === T.WATER) continue;
    out.push({ x: s.x, z: s.z, ry: Math.atan2(-dx, -dz), axis: Math.abs(dx) > Math.abs(dz) ? 'x' : 'z', n: sg.n, junction: !!sg.x, left: !!sg.l });
  }
  // One cycle for the crossings within 25 m of each other.
  const groups = [];
  for (const s of out) {
    let G = groups.find((o) => o.items.some((i) => (i.x - s.x) ** 2 + (i.z - s.z) ** 2 < 25 * 25));
    if (!G) { G = { items: [], axis: s.axis, off: (groups.length * 19) % 52 }; groups.push(G); }
    G.items.push(s);
    s.phase = s.axis === G.axis ? 0 : 1;
    s.off = G.off;
  }
  world.extraSignals = out;
  // Round the square and its far kerbs, these (and the real street
  // furniture) replace what the furniture scan would place.
  const D = world.district;
  const Z = { x0: P.x0 - 18, x1: Math.max(P.x1 + 18, D ? D.EAST_ST[1] + D.EAST_WALK + 1 : 0), z0: P.z0 - 18, z1: P.z1 + 18 };
  for (const s of out) {
    Z.x0 = Math.min(Z.x0, s.x - 6); Z.x1 = Math.max(Z.x1, s.x + 6);
    Z.z0 = Math.min(Z.z0, s.z - 6); Z.z1 = Math.max(Z.z1, s.z + 6);
  }
  world.realZone = Z;
  return out;
}
