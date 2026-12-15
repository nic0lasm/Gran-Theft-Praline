// The take of a bank job (bankDefs.js): a black holdall on his back,
// heavy with notes (no full sprint with it). It only becomes his money once
// the police have lost him: busted or killed before that, the bag is gone.
// Some bundles hide a dye pack: a few seconds out of the door it goes off,
// red smoke pouring from the bag, the notes in that bundle stained and
// worthless, and the smoke tells the police where he is.

import * as THREE from 'three';
import { rand, formatMoney } from '../util.js';

const BAG_COL = 0x1c1e21;
const _p = new THREE.Vector3();

export class BankJob {
  constructor(game) {
    this.game = game;
    this.bag = null; // { cash, dyes: [{ amount, t, done }], name, out, carry, h, smokeT, smokeD }
  }

  // Notes from a trolley in the bag (dye: one pack hidden in them). quiet:
  // no bank's name for the market (a street cash machine, atmRaid.js).
  add(amount, dye, shop, quiet = false) {
    const g = this.game, pl = g.player;
    if (!this.bag) {
      this.bag = { cash: 0, dyes: [], name: shop && shop.door ? shop.door.label : 'la banque', out: false, carry: null, h: null, smokeT: 0, smokeD: 0 };
      this.wear(pl);
      if (g.stocks && !quiet) g.stocks.bankHit(this.bag.name);
    }
    const b = this.bag;
    b.cash += amount;
    if (dye) b.dyes.push({ amount, t: 0, done: false });
    g.audio.cash();
    g.hud.toast(`${formatMoney(amount)} de plus dans le sac (${formatMoney(b.cash)}).`);
  }

  // The holdall on his back (again after a change of clothes: a new body).
  wear(pl) {
    const b = this.bag;
    if (!b || !pl.h) return;
    b.carry = pl.h.addCarry('duffel', BAG_COL);
    b.h = pl.h;
  }

  takeOff() {
    const b = this.bag;
    if (!b || !b.carry) return;
    const C = b.h && b.h.carry, i = C ? C.indexOf(b.carry) : -1;
    if (i >= 0) C.splice(i, 1);
    b.carry.mesh.removeFromParent();
    b.carry = null;
  }

  // How much the bag slows a sprint (m/s off).
  weight() {
    return this.bag ? Math.min(1.4, 0.5 + this.bag.cash / 40000) : 0;
  }

  // Busted, killed, a new game: the bag stays behind.
  reset() {
    if (!this.bag) return;
    const g = this.game, lost = this.bag.cash;
    this.takeOff();
    this.bag = null;
    g.hud.timer(null);
    if (lost > 0 && g.hud) g.hud.toast(`Le sac de billets est resté derrière : ${formatMoney(lost)} perdus.`);
  }

  update(dt) {
    const b = this.bag;
    if (!b) return;
    const g = this.game, pl = g.player, pol = g.police;
    if (pl.h !== b.h) this.wear(pl);
    if (pl.dead) return;
    // Out of the bank: the dye packs' timers start.
    if (!g.interior && !b.out) {
      b.out = true;
      b.dyes.forEach((d, i) => { d.t = rand.range(3.5, 7) + i * 2.2; });
      if (g.partner) g.partner.say('joBankOut', true, 3);
    }
    if (b.out && !g.interior) {
      for (const d of b.dyes) {
        if (d.done || (d.t -= dt) > 0) continue;
        d.done = true;
        const lost = Math.round(d.amount * 0.85 / 50) * 50;
        b.cash = Math.max(0, b.cash - lost);
        b.smokeT = 3.2;
        g.audio.noiseBurst(0.35, 700, 0.3, 0.8);
        g.audio.noiseBurst(2.2, 2400, 0.08, 0.5, 'highpass');
        g.hud.toast(`Un pack de colorant explose dans le sac ! ${formatMoney(lost)} en billets maculés de rouge, bons à jeter.`);
        g.stats.bankDye = (g.stats.bankDye || 0) + 1;
        if (g.partner) g.partner.say('joBankDye', true, 3);
        // (a red cloud: anyone looking for him knows where he is)
        if (pol.wanted > 0) pol.lastSeen = { x: pl.x, z: pl.z };
      }
      // The red smoke pouring out of the bag.
      if (b.smokeT > 0) {
        b.smokeT -= dt;
        b.smokeD -= dt;
        if (b.smokeD <= 0 && b.carry) {
          b.smokeD = 0.09;
          b.carry.mesh.getWorldPosition(_p);
          g.effects.dye(_p, Math.min(1, b.smokeT / 2));
        }
      }
      // The police have lost him: the take is his.
      if (pol.wanted === 0 && !pl.cuffed && !pl.cuffs) this.payout();
    }
  }

  payout() {
    const g = this.game, b = this.bag;
    this.takeOff();
    this.bag = null;
    g.addMoney(b.cash);
    g.stats.bankJobs = (g.stats.bankJobs || 0) + 1;
    g.stats.bankTake = (g.stats.bankTake || 0) + b.cash;
    g.audio.cash();
    g.hud.big('BRAQUAGE RÉUSSI', `${b.name} : ${formatMoney(b.cash)} à vous`, 4);
    if (g.partner) g.partner.say('joBankClear', true, 3);
    if (g.persist) g.persist();
  }
}
