// The take of a jeweller's job (jewelDefs.js): a leather satchel at his hip,
// heavy with rings, chains and watches. Jewels are not cash: once the police
// have lost him, Lulu's fence takes them off his hands for a part of what
// the shop asked (stolen stones sell low). Busted or killed before that,
// the satchel is gone.

import { formatMoney } from '../util.js';

const BAG_COL = 0x3b2a1e;
// What the fence pays of the shop's price.
export const FENCE = 0.55;
const KINDS = { rings: 'bagues', chains: 'colliers', watches: 'montres', gems: 'diamants' };

export class JewelJob {
  constructor(game) {
    this.game = game;
    this.pouch = null; // { value, kinds: {}, name, out, carry, h }
  }

  // A counter swept into the satchel.
  add(value, kind, shop) {
    const g = this.game, pl = g.player;
    if (!this.pouch) {
      this.pouch = { value: 0, kinds: {}, name: shop && shop.door ? shop.door.label : 'la bijouterie', out: false, carry: null, h: null };
      this.wear(pl);
      if (g.stocks) g.stocks.jewelHit(this.pouch.name);
    }
    const P = this.pouch;
    P.value += value;
    P.kinds[kind] = (P.kinds[kind] || 0) + 1;
    g.audio.cash();
    g.hud.toast(`${KINDS[kind] ? KINDS[kind][0].toUpperCase() + KINDS[kind].slice(1) : 'Bijoux'} pour ${formatMoney(value)} dans la sacoche (${formatMoney(P.value)} en tout, prix boutique).`);
  }

  // The satchel at his hip (again after a change of clothes: a new body).
  wear(pl) {
    const P = this.pouch;
    if (!P || !pl.h) return;
    P.carry = pl.h.addCarry('side', BAG_COL);
    P.h = pl.h;
  }

  takeOff() {
    const P = this.pouch;
    if (!P || !P.carry) return;
    const C = P.h && P.h.carry, i = C ? C.indexOf(P.carry) : -1;
    if (i >= 0) C.splice(i, 1);
    P.carry.mesh.removeFromParent();
    P.carry = null;
  }

  // Busted, killed: the satchel stays behind.
  reset() {
    if (!this.pouch) return;
    const g = this.game, lost = this.pouch.value;
    this.takeOff();
    this.pouch = null;
    if (lost > 0 && g.hud) g.hud.toast(`La sacoche de bijoux est restée derrière : ${formatMoney(lost)} de bijoux perdus.`);
  }

  update(dt) {
    const P = this.pouch;
    if (!P) return;
    const g = this.game, pl = g.player;
    if (pl.h !== P.h) this.wear(pl);
    if (pl.dead) return;
    if (!g.interior && !P.out) {
      P.out = true;
      if (g.partner) g.partner.say('joJewelOut', true, 3);
    }
    // The police have lost him: Lulu's fence buys the lot.
    if (P.out && !g.interior && g.police.wanted === 0 && !pl.cuffed && !pl.cuffs) this.payout();
  }

  payout() {
    const g = this.game, P = this.pouch;
    this.takeOff();
    this.pouch = null;
    const cash = Math.round(P.value * FENCE / 10) * 10;
    g.addMoney(cash);
    g.stats.jewelJobs = (g.stats.jewelJobs || 0) + 1;
    g.stats.jewelTake = (g.stats.jewelTake || 0) + cash;
    g.audio.cash();
    g.hud.big('BRAQUAGE RÉUSSI', `${P.name} : le receleur de Lulu vous en donne ${formatMoney(cash)}`, 4);
    if (g.phone && g.phone.text) g.phone.text('Lulu', `Mon gars a vu tes bijoux. ${formatMoney(P.value)} en boutique, ${formatMoney(cash)} pour toi, c’est le prix des cailloux chauds. C’est sur ton compte.`);
    if (g.partner) g.partner.say('joJewelClear', true, 3);
    if (g.persist) g.persist();
  }
}
