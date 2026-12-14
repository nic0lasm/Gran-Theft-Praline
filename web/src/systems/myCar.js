// The player's own car, as in GTA: the last car he had prepared at Peinture
// Express (or that Sami delivered) is his. It keeps its paint and parts in
// the save, never gets cleared away with the abandoned cars, shows on the
// minimap, and Sami brings it back on the phone: free when it is not out
// in the streets, 50 € to fetch it from across town, 250 € of insurance
// when it was wrecked.

import { dist } from '../util.js';

export const MYCAR_FETCH = 50, MYCAR_INSURANCE = 250;

export class MyCar {
  constructor(game) {
    this.game = game;
    this.rec = null; // { type, paint, tune, wrecked }
    this.v = null;
    this.t = 0;
  }

  load(rec) {
    this.rec = rec && rec.type ? rec : null;
    this.v = null;
  }

  reset() { /* the car stays where it was (a respawn keeps the world) */ }

  // This one is his now (a purchase at the body shop, a delivery).
  adopt(v) {
    if (!v || v.isBoat || v.def.bike) return;
    const g = this.game;
    const fresh = this.v !== v;
    if (this.v && this.v !== v) this.v.personal = false;
    this.v = v;
    v.personal = true; v.playerOwned = true; v.needsWire = false;
    this.store();
    if (fresh && !this.told) { this.told = true; g.hud.toast('C’est désormais votre voiture : elle reste où vous la laissez, apparaît sur la minicarte, et Sami (téléphone) vous la ramène.'); }
  }

  store() {
    const v = this.v;
    if (!v) return;
    // (the guns in its boot stay with it: armory.js)
    this.rec = { type: v.type, paint: v.bodyMat ? v.bodyMat.color.getHex() : (v.paint || null), tune: v.tune ? { ...v.tune } : null, wrecked: false, armory: v.armory || null };
  }

  update(dt) {
    if ((this.t -= dt) > 0) return;
    this.t = 1;
    const v = this.v;
    if (!v) return;
    if (v.dead) {
      this.v = null; v.personal = false;
      if (this.rec) { this.rec.wrecked = true; this.rec.armory = null; }
      this.game.hud.toast(`Votre voiture est détruite. Sami peut vous en livrer une identique (assurance ${MYCAR_INSURANCE} €).`);
    } else if (v.removed) {
      // (towed to the pound, sold to the garage): no longer out there
      this.v = null;
    }
  }

  // What Sami asks to bring it to the kerb near the player.
  quote() {
    const g = this.game, pl = g.player, v = this.v;
    if (!this.rec) return null;
    if (v && !v.dead && !v.removed) {
      const d = dist(v.x, v.z, pl.x, pl.z);
      return { price: d < 80 ? 0 : MYCAR_FETCH, near: d < 80 };
    }
    return { price: this.rec.wrecked ? MYCAR_INSURANCE : 0, near: false };
  }

  // Sami parks it nearby (the phone's spawnNear), with its paint and parts.
  deliver(spawnNear) {
    const g = this.game, r = this.rec;
    if (!r) return null;
    const old = this.v;
    const v = spawnNear(r.type, r.paint);
    if (!v) return null;
    if (old && !old.removed && old !== g.player.vehicle) g.removeVehicle(old);
    if (r.paint != null && v.bodyMat) { v.bodyMat.color.setHex(r.paint); v.paint = r.paint; }
    if (r.tune) {
      v.tune = { ...r.tune };
      v.tune.base = v.maxHealth;
      v.maxHealth = Math.round(v.maxHealth * (1 + 0.3 * (v.tune.armor || 0)));
      v.health = v.maxHealth;
    }
    r.wrecked = false;
    if (r.armory && Object.keys(r.armory).length) { v.armory = r.armory; g.armory.cars.add(v); }
    this.adopt(v);
    return v;
  }
}
