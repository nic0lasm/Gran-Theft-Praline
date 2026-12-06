// The stolen pralines the player carries around: boxes taken from the Pralus
// shop, the warehouse, the armoured van, the Baron's cage. Lulu buys them at
// the Comptoir du Palais; his price moves from day to day and climbs before
// Christmas, when everybody wants pralines.

import { formatMoney } from '../util.js';

const BASE = 26; // € per box, Lulu's price on an ordinary day

// A stable pseudo-random factor for a calendar day (same price all day).
function dayFactor(date) {
  const k = date.getFullYear() * 400 + date.getMonth() * 31 + date.getDate();
  const x = Math.sin(k * 12.9898) * 43758.5453;
  return 0.85 + (x - Math.floor(x)) * 0.35;
}

export class Stock {
  constructor(game) {
    this.game = game;
    this.count = 0;
    this.sold = 0; // boxes sold since the start (stats)
  }

  add(n) { this.count = Math.max(0, this.count + Math.round(n)); }

  // Lulu's price per box today, and why.
  price() {
    const d = this.game.sky?.date || new Date();
    let p = BASE * dayFactor(d), why = '';
    const m = d.getMonth(), day = d.getDate();
    if (m === 11 && day <= 24) { p *= 1.45; why = 'les fêtes approchent, Paris en redemande'; }
    else if (m === 11 || (m === 0 && day <= 6)) { p *= 0.8; why = 'après Noël, plus personne n’en veut'; }
    else if (m === 1 && day >= 7 && day <= 14) { p *= 1.2; why = 'la Saint-Valentin'; }
    return { each: Math.round(p), why };
  }

  // Sells n boxes (all by default) to Lulu. Returns the money made.
  sell(n = this.count) {
    const g = this.game;
    n = Math.min(n, this.count);
    if (n <= 0) return 0;
    const { each } = this.price();
    const total = each * n;
    this.count -= n;
    this.sold += n;
    g.addMoney(total);
    g.stats.boxesSold = (g.stats.boxesSold || 0) + n;
    g.hud.toast(`Lulu compte les billets : ${n} boîte${n > 1 ? 's' : ''} à ${formatMoney(each)}, ${formatMoney(total)} pour vous.`);
    g.persist();
    return total;
  }

  // Menu rows for the bar (hud.shop items).
  menuItems(onDone) {
    const g = this.game, { each, why } = this.price();
    if (!this.count) return [{ label: 'Écouler la marchandise (vous n’avez aucune boîte)', price: 0, action: () => { g.hud.closeShop(); g.hud.toast('Lulu : « Reviens avec des pralines. La boutique de la rue de Brest, l’entrepôt du quai… sers-toi. »'); return true; } }];
    const rows = [{ label: `Écouler tout le stock : ${this.count} boîte${this.count > 1 ? 's' : ''} à ${formatMoney(each)}${why ? ` (${why})` : ''}`, price: -each * this.count, action: () => { g.hud.closeShop(); this.sell(); onDone?.(); return true; } }];
    if (this.count > 10) rows.push({ label: 'En vendre seulement 10', price: -each * 10, action: () => { g.hud.closeShop(); this.sell(10); onDone?.(); return true; } });
    return rows;
  }
}
