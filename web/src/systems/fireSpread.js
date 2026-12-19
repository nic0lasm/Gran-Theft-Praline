// A burning car sets fire to the cars beside it, the wind deciding which.
//
// A car on fire gives off a few megawatts (2 to 8 measured in fire tests,
// a third of it radiated). What stands round it is heated by the flames'
// radiation, falling with the square of the distance from them, and, where
// the flames reach it, licked by them. In still air the flames stand over
// the wreck: a car parked a metre away at its side gets ~14 kW/m², not
// quite enough to set its tyres and plastics going before the fire burns
// down. In a wind the flames lie over downwind (fire tilt, plumes.js:
// flameTan): the car on that side gets several times more, flames on its
// body in a gale, and catches; the one upwind barely warms. Rain on the
// bodies keeps them longer. A burning pool of petrol heats them as well.
//
// Each car keeps a dose: it grows with the flux above the critical one for
// a car's plastics (~10 kW/m², more when wet), and fades again once the
// fire is out or has moved off. A full dose and it burns (as if hit by an
// explosion: burnTimer, then it goes up and its wreck burns on in turn).

import { rand } from '../util.js';
import { WEATHER } from './weather.js';
import { flameTan } from './plumes.js';

const STEP = 0.2; // s between two looks
const NEAR = 140; // m: fires simulated round the player
const CHI = 0.3; // radiated share of the fire's power
const Q_CRIT = 10; // kW/m²: what a car's plastics stand for good
const DOSE_K = 1500; // (kW/m²)·s above the critical flux to set it going
const LICK = 40; // kW/m² more where the flames touch it
const E_FLAME = 60; // kW/m²: a car fire's flames' own emissive power
const COOL = 0.03; // dose lost per second without enough heat
const _a = { x: 0, y: 0, z: 0, u: 0 };

// The distance (m) from (x, z) to a car's footprint (0 inside).
function rectDist(v, x, z) {
  const c = Math.cos(-v.heading), s = Math.sin(-v.heading);
  const lx = x - v.x, lz = z - v.z;
  const px = lx * c + lz * s, pz = -lx * s + lz * c;
  const dx = Math.max(0, Math.abs(px) - v.halfW), dz = Math.max(0, Math.abs(pz) - v.halfL);
  return Math.hypot(dx, dz);
}

export class FireSpread {
  constructor(game) {
    this.game = game;
    this.on = true;
    this.t = 0;
    this.src = []; // this look's fires: { x, z, y0, Q kW, H flame height, uc, from, v }
    this.stats = { caught: 0, looks: 0 };
  }

  reset() { this.t = 0; this.src.length = 0; }

  // The fires burning now near the player.
  gather() {
    const g = this.game, pl = g.player, S = this.src;
    S.length = 0;
    for (const v of g.vehicles) {
      if (v.isBoat || Math.abs(v.x - pl.x) > NEAR || Math.abs(v.z - pl.z) > NEAR) continue;
      if (v.dead && v.wreckFire > 0) {
        // (a wreck fully alight: ~4 MW, dying down over its last seconds)
        const k = Math.min(1, v.wreckFire / 15);
        S.push({ x: v.x, z: v.z, y0: (v.y || 0) + 0.9, Q: 4000 * k, H: 1.5 + 2 * k, uc: 0.8, from: v.lastHitBy || null, v });
      } else if (!v.dead && v.burnTimer > 0) {
        S.push({ x: v.x, z: v.z, y0: (v.y || 0) + 1, Q: 1500, H: 2, uc: 0.8, from: v.lastHitBy || null, v });
      }
    }
    const C = g.combat;
    if (C && C.fires) for (const f of C.fires) {
      if (f.done || f.interior || Math.abs(f.x - pl.x) > NEAR || Math.abs(f.z - pl.z) > NEAR) continue;
      const k = Math.min(1, f.life / 2.5);
      S.push({ x: f.x, z: f.z, y0: 0.1, Q: 1500 * k, H: 1.6, uc: 1.3, from: f.from, v: null });
    }
    return S;
  }

  update(dt) {
    const g = this.game;
    if (!this.on || g.interior) return;
    if ((this.t += dt) < STEP) return;
    const step = this.t;
    this.t = 0;
    const S = this.gather();
    this.stats.looks++;
    const wet = WEATHER.wet || 0, qc = Q_CRIT + 6 * wet;
    // Each fire's flames, laid over by the wind at their height.
    for (const f of S) {
      let dx = 0, dz = 0, tn = 0;
      if (g.wind) {
        g.wind.air(f.x, f.y0 + f.H * 0.5, f.z, _a);
        const U = Math.hypot(_a.x, _a.z);
        if (U > 1e-3) { dx = _a.x / U; dz = _a.z / U; tn = flameTan(U, f.uc); }
      }
      const sn = tn / Math.sqrt(1 + tn * tn), cs = 1 / Math.sqrt(1 + tn * tn);
      // (the middle of the flames, and their tip)
      f.mx = f.x + dx * f.H * 0.5 * sn; f.mz = f.z + dz * f.H * 0.5 * sn; f.my = f.y0 + f.H * 0.5 * cs;
      f.tx = f.x + dx * f.H * sn; f.tz = f.z + dz * f.H * sn; f.ty = f.y0 + f.H * cs;
      f.sin = sn;
    }
    for (const v of g.vehicles) {
      if (v.dead || v.isBoat || v.burnTimer > 0) { if (v.fireDose) v.fireDose = 0; continue; }
      let q = 0, from = null, best = 0;
      for (const f of S) {
        if (f.v === v || Math.abs(f.x - v.x) > 9 || Math.abs(f.z - v.z) > 9) continue;
        // Radiation from the middle of the flames.
        const h = rectDist(v, f.mx, f.mz), dy = f.my - ((v.y || 0) + 0.8);
        const R2 = Math.max(0.25, h * h + dy * dy);
        // (never more than what a sooty flame's surface gives off itself)
        let qi = Math.min(E_FLAME, CHI * f.Q / (4 * Math.PI * R2));
        // The flames on it: their tip over its body, not too high.
        if (rectDist(v, f.tx, f.tz) < 0.4 && f.ty < (v.y || 0) + 2.6) qi += LICK * Math.min(1, f.Q / 2500);
        q += qi;
        if (qi > best) { best = qi; from = f.from; }
      }
      if (q > qc) {
        v.fireDose = (v.fireDose || 0) + (q - qc) / DOSE_K * step;
        v.fireQ = q;
        if (v === g.player.vehicle && v.fireDose > 0.3 && !v.fireTold) { v.fireTold = true; g.hud.toast('La chaleur de l’incendie gagne votre voiture : éloignez-la'); }
        if (v.fireDose >= 1) {
          v.fireDose = 0;
          v.burnTimer = rand.range(8, 14);
          v.caughtFire = true;
          if (from === 'player') v.lastHitBy = 'player';
          this.stats.caught++;
        }
      } else if (v.fireDose) {
        v.fireDose = Math.max(0, v.fireDose - COOL * step);
        v.fireQ = q;
        if (!v.fireDose) v.fireTold = false;
      }
    }
  }

  // The flux (kW/m²) a car gets now (tests).
  fluxOn(v) { return v.fireQ || 0; }
}

export { rectDist };
