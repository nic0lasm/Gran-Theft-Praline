// Hire scooters: electric kick scooters left on the pavements round the
// player (in twos and threes by the kerb, now and then one on its own,
// some dumped on their side), free to take: F, and 1 € to unlock it.
// Passers-by ride them in the traffic too (traffic.js TRAFFIC_TYPES).

import { Vehicle, fitsAt } from '../entities/vehicle.js';
import { T } from '../world/grid.js';
import { dist, rand } from '../util.js';

const WANT = 7; // parked within reach of the player

export class Scooters {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.t = 0;
  }

  reset() {
    for (const v of this.list) if (!v.removed && this.game.player.vehicle !== v) this.game.removeVehicle(v);
    this.list = [];
    this.t = 0;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    // The unlock, once the player is on one.
    const pv = pl.vehicle;
    if (pv && pv.rental && !pv.paid) {
      pv.paid = true;
      if (g.money >= 1) { g.money -= 1; g.audio.cash && g.audio.cash(); g.hud.toast('Trottinette déverrouillée : 1 €. 25 km/h maxi.'); }
      else g.hud.toast('Trottinette déverrouillée… avec la carte de quelqu’un d’autre.');
    }
    if ((this.t -= dt) > 0) return;
    this.t = 1.2;
    if (g.interior) return;
    // Far ones go (unseen); new ones are set down out of sight.
    let near = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];
      if (v.removed) { this.list.splice(i, 1); continue; }
      if (v.driver) v.dumpLean = 0;
      if (v.driver) { if (v !== pl.vehicle) { v.rental = false; this.list.splice(i, 1); } continue; } // (someone rode off on it)
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (d > 150 && !g.traffic.inView(v, d)) { g.removeVehicle(v); this.list.splice(i, 1); continue; }
      if (d < 110) near++;
    }
    if (near < WANT) this.place();
  }

  // A few on the pavement by the kerb, 30-100 m off, out of sight.
  place() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 12; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(30, 100);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      const t = grid.type(x, z);
      if (t !== T.OPEN && t !== T.PLAZA || grid.blocked(x, z)) continue;
      // (by a road, not out in a courtyard)
      const rd = grid.findNearest(x, z, (c) => c === T.ROAD, 4);
      if (!rd) continue;
      const dr = dist(x, z, rd.x, rd.z);
      if (dr < 1.1 || dr > 3.2) continue;
      if (g.traffic.inView({ x, z }, r)) continue;
      let crowd = false;
      for (const o of g.vehicles) if (Math.abs(o.x - x) < 3 && Math.abs(o.z - z) < 3) { crowd = true; break; }
      if (crowd) continue;
      // Along the kerb, side by side.
      const nx = (x - rd.x) / dr, nz = (z - rd.z) / dr; // away from the road
      const n = rand() < 0.35 ? 1 : rand() < 0.6 ? 2 : 3;
      const h = Math.atan2(nx, nz) + (rand() < 0.5 ? Math.PI / 2 : -Math.PI / 2) + rand.range(-0.35, 0.35);
      let put = 0;
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * 0.62;
        const sh = h + rand.range(-0.12, 0.12);
        if (!fitsAt('trottinette', x + nx * o, z + nz * o, sh, grid)) continue;
        const v = new Vehicle('trottinette', x + nx * o, z + nz * o, sh);
        v.parked = true; v.rental = true;
        // (one in four dumped on its side)
        if (rand() < 0.25) { v.lean = v.dumpLean = 1.38 * (rand() < 0.5 ? 1 : -1); }
        g.addVehicle(v);
        this.list.push(v);
        put++;
      }
      if (put) return true;
    }
    return false;
  }
}
