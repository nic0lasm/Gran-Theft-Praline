// Alarm sirens on the shopfronts: the white box with its coloured flash
// that most shops of the Presqu'île have high on one pier, above the house
// number, on the side away from their projecting sign.
//
// Boxes into the shopfronts' frames (no new material, no new draw).

import { box, frameOf, lin } from './frontKit.js';
import { hashString, makeRng } from '../util.js';

const ALARM_P = {
  jewels: 0.9, bank: 0.85, phones: 0.8, glasses: 0.7, pharma: 0.7, perfume: 0.6, clothes: 0.55, shoes: 0.55,
  media: 0.6, books: 0.4, chocolate: 0.4, deco: 0.45, bread: 0.3, bouchon: 0.2, cafe: 0.2, fastfood: 0.25,
};
const LENS = ['#e2661a', '#e2661a', '#e2661a', '#2c5cc0', '#c42d2a'];

// numbers: as planned by entrances.js (a shop's goes on one of its piers).
export function addAlarms(acc, fronts, numbers) {
  const plate = lin('#c8c8c3'), body = lin('#e8e8e3'), slit = lin('#8c8c88');
  let n = 0;
  for (const f of fronts) {
    if (f.own || !f.pier || f.pier < 0.28) continue;
    const rng = makeRng(hashString('alarme' + f.n + f.x.toFixed(1)));
    if (rng() > (ALARM_P[f.g] ?? 0.45)) continue;
    const F = frameOf(f), h = f.w / 2;
    // Away from the projecting sign, else from the pier with the number.
    const numberAt = (s) => {
      const u = s * (h - f.pier / 2), x = f.x + F.T[0] * u, z = f.z + F.T[2] * u;
      return numbers.some((m) => m.nx * f.nx + m.nz * f.nz > 0.9 && Math.hypot(m.x - x, m.z - z) < 0.4);
    };
    let side = f.signU ? -Math.sign(f.signU) : rng() < 0.5 ? -1 : 1;
    if (!f.signU && numberAt(side) && !numberAt(-side)) side = -side;
    const u = side * (h - f.pier / 2), d = f.dFront, v0 = 2.86;
    const lens = lin(LENS[Math.floor(rng() * LENS.length)]);
    box(acc, F, u - 0.11, u + 0.11, v0, v0 + 0.29, d, d + 0.02, plate);
    box(acc, F, u - 0.095, u + 0.095, v0 + 0.015, v0 + 0.275, d + 0.02, d + 0.085, body);
    box(acc, F, u - 0.075, u + 0.075, v0 + 0.2, v0 + 0.25, d + 0.085, d + 0.097, lens);
    for (const y of [0.05, 0.075, 0.1]) box(acc, F, u - 0.05, u + 0.05, v0 + y, v0 + y + 0.008, d + 0.085, d + 0.087, slit, 'lrtb');
    n++;
  }
  return n;
}
