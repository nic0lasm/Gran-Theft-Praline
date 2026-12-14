// What the hero wears, and where he gets it: the real clothes and shoe
// shops of the city (clothesDefs.js, one room behind every men's or mixed
// shop front), the wardrobe of the hideout and of his flats. GTA's clothes
// shops: before the long mirror the eye comes round to face him, the menu
// on the right, each garment put on at once (the shirt, the trousers, the
// shoes, a cap or a hat, sunglasses); bought, it waits in his wardrobe.
// Or not bought: worn out of the fitting room with the tags on, the gates
// ring at the door and the guard comes (the shop's alarm, a star).
// The police go by what witnesses saw: the radio describes his clothes
// (police.js suspect), and in a new look, out of their sight, they only
// know him up close (as after taking off the balaclava).
// The look itself is drawn by entities/clothes.js.

import * as THREE from 'three';
import { ITEM, ITEMS, SLOTS, SLOT_NAMES, DEFAULT_LOOK, lookWords, lookKey, setClothUniforms, gearGroup } from '../entities/clothes.js';
import { FIT } from './clothesDefs.js';
import { formatMoney, hashString, makeRng } from '../util.js';

// What a shop is, from its OSM name and kind: null for those where he finds
// nothing (women's, children's, bridal, lingerie, tailoring, costumes).
const NOT_FOR_HIM = /(etam|undiz|princesse|petit bateau|pareil au m|jacadi|oka[iï]di|vertbaudet|bonpoint|tartine|courbettes|elephanteau|lullli|baobab|mariage|mari[ée]e|sposa|nuptial|pronovias|bride|calzedonia|intimissimi|tezenis|wolford|aubade|\bdim\b|lingerie|maje|caroll|promod|pimkie|morgan|des petits hauts|ba&sh|s[ée]zane|sess[uù]n|comptoir des cotonniers|claudie pierlot|g[ée]rard darel|max ?mara|marina rinaldi|elena miro|mes demoiselles|cot[ée]lac|vanessa bruno|isabel marant|tara jarmon|liu jo|elisabetta|stella forest|sarah pacini|blush|banana moon|darjeeling|rougegorge|livy|femme|fille|demoiselle|madame|mademoiselle|\bmiss\b|lady|enfant|kids|b[ée]b[ée]|1 2 3|naf naf|cache cache|repetto|camaieu|jennyfer|ofeminine|girls|hellocutie|paquita|louize|suzanne|soeur|odaje|antonelle|xavanne|grace & mila|lili|simone|luna paige|amazone|retouche|arts martiaux|barber|costum|bal masqu|record|showroom|sari|bombay|couture|sur mesure)/i;
export function shopKind(name, kind) {
  const n = name || '';
  if (NOT_FOR_HIM.test(n)) return null;
  if (/(chapell|borsalino|chapeau)/i.test(n)) return 'hatter';
  if (/(stock am[ée]ricain|surplus|militaire|army)/i.test(n)) return 'surplus';
  if (kind === 'shoes' || /(shoes|chaussure|paraboot|weston|mephisto|camper|geox|sebago|bocage|[ée]ram\b|jonak|manfield|heschung|rieker|tamaris|gabor|foot locker|basket|new balance|timberland|pied|sneaker|solespace|pronto)/i.test(n)) return 'shoes';
  if (/(frip|vintage|kilo|seconde main|d[ée]stockage|outlet|planète marques|plan[eè]te marques|stocks? |troc|d[ée]p[oô]t|pop corn)/i.test(n)) return 'thrift';
  if (/(hugo boss|lacoste|ralph lauren|de fursac|weston|zadig|kooples|sandro|barbour|a\.?p\.?c|officine|eden park|tommy|boggi|c\.p\. company|fusalp|balibaris|massimo dutti|scotch|figaret|serge blanco|hartford|vicomte|bexley|\bcos\b|bonne gueule|fathers|maison franc|kujten|falconeri|bompard|iro\b|maison brochier|prestance|armor lux|saint james|aigle|north face|smart)/i.test(n)) return 'designer';
  return 'chain';
}
const MULT = { chain: 1, designer: 2.8, thrift: 0.45, surplus: 0.7, shoes: 1.05, hatter: 1.2 };
const TIER_WORDS = { chain: 'Chaîne', designer: 'Créateur', thrift: 'Friperie', surplus: 'Surplus', shoes: 'Chaussures', hatter: 'Chapelier' };

// What a given shop has on its rails (its name gives the same stock every
// visit).
const clothesOf = (shop) => (shop && (shop.clothes || shop.def.clothesShop)) || null;
function stockOf(shop) {
  const c = clothesOf(shop);
  if (c.stock) return c.stock;
  const rng = makeRng(hashString(c.name) + 17);
  const pick = (list, n) => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
  const of = (slot, f = () => true) => ITEMS.filter((it) => it.slot === slot && f(it)).map((it) => it.id);
  const plain = (it) => !it.surplus && !it.hatter;
  const name = c.name.toLowerCase();
  let ids = [];
  switch (c.kind) {
    case 'shoes': ids = of('shoes', plain); break;
    case 'hatter': ids = [...of('hat'), ...of('glasses')]; break;
    case 'surplus': ids = [...ITEMS.filter((it) => it.surplus).map((it) => it.id), 'kaki', 'chino-kaki', 'sweat-noir', 'bonnet-noir', 'casquette-noire', 'pull-gris']; break;
    case 'thrift': ids = [...pick(of('top', (it) => !it.hatter), 9), ...pick(of('bottom'), 6), ...pick(of('shoes'), 3), ...pick(of('hat', (it) => !it.hatter), 4), ...pick(of('glasses'), 1)]; break;
    case 'designer': ids = [...pick(['oxford-blanc', 'chemise-noire', 'rayee', 'pull-marine', 'pull-gris', 'bordeaux', 'mariniere', 'chemise-jean'], 6), ...pick(['costume', 'flanelle', 'chino-beige', 'jean-noir', 'velours', 'jean-brut'], 4), ...pick(['mocassins', 'bottines', 'derbies-noires', 'baskets-blanches'], 3), 'gapette', 'aviateur']; break;
    default: ids = [...pick(of('top', plain), 8), ...pick(of('bottom', plain), 6), ...pick(of('shoes', plain), 3), ...pick(of('hat', plain), 4), ...pick(of('glasses'), 1)];
  }
  // (the brands known for one thing have it)
  if (/(saint james|armor lux)/.test(name)) ids.push('mariniere', 'pull-marine', 'bonnet-gris');
  if (/levi/.test(name)) ids.push('jean-brut', 'jean-noir', 'jean-clair', 'chemise-jean');
  if (/carhartt/.test(name)) ids.push('bonnet-moutarde', 'kaki', 'chino-kaki', 'sweat-noir');
  c.stock = [...new Set(ids)].filter((id) => ITEM[id]);
  return c.stock;
}

const _v = new THREE.Vector3();

export class Wardrobe {
  constructor(game) {
    this.game = game;
    this.look = { ...DEFAULT_LOOK };
    this.owned = new Set(Object.values(DEFAULT_LOOK).filter(Boolean));
    this.unpaid = new Set(); // worn with the tags on, in the shop he is in
    this.view = null; // the fitting view while the menu is open
    this.cat = 'top';
    this.steal = false;
  }

  reset() {
    this.close();
    this.look = { ...DEFAULT_LOOK };
    this.owned = new Set(Object.values(DEFAULT_LOOK).filter(Boolean));
    this.unpaid.clear();
    this.dress();
  }

  load(d) {
    this.reset();
    if (!d) return;
    for (const id of d.owned || []) if (ITEM[id]) this.owned.add(id);
    for (const s of SLOTS) { const id = d.look && d.look[s]; this.look[s] = id && ITEM[id] && this.owned.has(id) ? id : DEFAULT_LOOK[s]; }
    this.dress();
  }

  store() { return { look: { ...this.look }, owned: [...this.owned] }; }

  // The hero as he is dressed now: his avatar's garments and the gear on his
  // skull (not on Jo when she is the one played, systems/partner.js).
  dress() {
    const g = this.game, pl = g.player;
    setClothUniforms(this.look);
    if (!pl || !pl.h) return;
    const asJo = g.partner && g.partner.as;
    pl.h.setGear(asJo ? null : gearGroup(this.look));
  }

  words() { return lookWords(this.look); }

  // Turned away at a club's door (nightlife.js): a tracksuit, fatigues.
  sloppy() { return /^(jogging|treillis)/.test(this.look.bottom || '') || this.look.top === 'camo'; }
  key() { return lookKey(this.look); }

  wear(slot, id) {
    const old = this.look[slot];
    if (old === id) return;
    if (old && this.unpaid.has(old)) this.unpaid.delete(old); // (back on the rail)
    this.look[slot] = id;
    this.dress();
    this.changed();
  }

  // A new look out of the police's sight: they look for the old one.
  changed() {
    const g = this.game, P = g.police;
    if (P && P.wanted > 0 && P.descKey && P.descKey !== this.key() && !P.seen) {
      if (!P.disguised) {
        P.disguised = true;
        g.hud.toast(`Nouvelle tenue : la police cherche toujours un homme en ${P.descWords || 'chemise bleue'}. De près, ils vous reconnaîtront.`);
      }
    }
  }

  price(it, shop) {
    const c = clothesOf(shop), k = c ? MULT[c.kind] || 1 : 1;
    return Math.max(5, Math.round((it.price * k) / 5) * 5);
  }

  unpaidTotal() {
    const shop = this.game.interiors.current;
    let t = 0;
    for (const id of this.unpaid) t += this.price(ITEM[id], shop);
    return t;
  }

  payLabel() { return `Passer en caisse (${formatMoney(this.unpaidTotal())})`; }

  payAll(s) {
    const g = this.game, t = this.unpaidTotal();
    if (!t) return false;
    if (g.money < t) { g.hud.toast(`La vendeuse : « Ça fait ${formatMoney(t)}. » Vous n’avez pas assez.`); g.audio.fail(); return false; }
    g.addMoney(-t); g.audio.cash();
    for (const id of this.unpaid) this.owned.add(id);
    this.unpaid.clear();
    g.stats.clothesBought = (g.stats.clothesBought || 0) + 1;
    g.hud.toast(`La vendeuse retire les antivols : ${formatMoney(t)}. « Bonne journée ! »`);
    void s;
    return true;
  }

  fitLabel(s) {
    const c = clothesOf(s.current);
    return c ? `Essayer des vêtements — ${c.name}` : 'Essayer des vêtements';
  }

  // ---- In a shop ---------------------------------------------------------
  enterShop() { this.unpaid.clear(); this.steal = false; }

  // Out through the door with tags on: interiors.leave rang the gates (the
  // guard, a star); what he wears is his now.
  leaveShop() {
    const g = this.game;
    if (this.unpaid.size) {
      for (const id of this.unpaid) this.owned.add(id);
      g.stats.clothesStolen = (g.stats.clothesStolen || 0) + this.unpaid.size;
      this.unpaid.clear();
    }
  }

  openShop(s) {
    const shop = s.current;
    if (!clothesOf(shop)) return;
    const fit = shop.def.fit || FIT;
    this.open(s, { x: shop.B.ox + fit.x, z: shop.B.oz + fit.z, heading: fit.heading }, shop);
  }

  // The wardrobe at home: what he owns, free.
  openHome(s, spot) {
    const pl = this.game.player;
    this.open(s, spot || { x: pl.x, z: pl.z, heading: pl.heading + Math.PI }, null);
  }

  open(s, spot, shop) {
    const g = this.game, pl = g.player;
    if (g.partner && g.partner.as) { g.hud.toast('Jo garde ses propres fringues.'); return; }
    if (pl.busy) return;
    pl.x = spot.x; pl.z = spot.z; pl.heading = spot.heading; pl.vx = pl.vz = 0;
    this.view = { s, shop, t: 0, spot, before: { ...this.look }, hidden: new Set() };
    this.cat = shop ? (stockOf(shop).some((id) => ITEM[id].slot === 'top') ? 'top' : ITEM[stockOf(shop)[0]].slot) : 'top';
    const title = shop ? clothesOf(shop).name : 'Garde-robe';
    g.hud.shop(title, '', () => this.items(), { side: true, desc: () => this.desc(), onClose: () => this.close() });
    if (shop && !g.stats.clothesTold) { g.stats.clothesTold = 1; g.hud.toast('Cliquez un vêtement pour l’enfiler. Acheté, il rejoint votre garde-robe à la planque.'); }
  }

  close() {
    const V = this.view;
    if (!V) return;
    this.view = null;
    for (const r of V.hidden) r.visible = true;
    const g = this.game;
    if (V.shop && this.unpaid.size) {
      g.hud.toast(`Vous gardez sur vous ${formatMoney(this.unpaidTotal())} d’articles non payés : passez en caisse, ou l’antivol sonnera à la porte.`);
    }
  }

  desc() {
    const V = this.view, shop = V && V.shop;
    if (!shop) return 'Ce que vous avez acheté vous attend ici. Changer de tenue loin des yeux de la police brouille votre signalement.';
    const c = clothesOf(shop), n = this.unpaid.size;
    return `${TIER_WORDS[c.kind] || ''}. ${n ? `Sur vous, non payé : ${formatMoney(this.unpaidTotal())}.` : 'Tout ce que vous portez est payé.'}${this.steal ? ' Vous enfilez sans payer.' : ''}`;
  }

  items() {
    const g = this.game, V = this.view;
    if (!V) return [];
    const shop = V.shop;
    const ids = shop ? stockOf(shop) : [...this.owned];
    const slots = SLOTS.filter((sl) => ids.some((id) => ITEM[id].slot === sl) || (!shop && (sl === 'hat' || sl === 'glasses')));
    if (!slots.includes(this.cat)) this.cat = slots[0];
    const out = [];
    for (const sl of slots) out.push({ label: `${sl === this.cat ? '▾' : '▸'} ${SLOT_NAMES[sl]}`, tag: sl === this.cat ? 'Rayon' : 'Voir', action: () => { this.cat = sl; } });
    const cat = this.cat;
    const list = ids.filter((id) => ITEM[id].slot === cat);
    // (what he owns of this kind, also offered in a shop: put back on)
    if (shop) for (const id of this.owned) if (ITEM[id].slot === cat && !list.includes(id) && this.look[cat] === id) list.unshift(id);
    if (cat === 'hat' || cat === 'glasses') out.push({ label: cat === 'hat' ? '   Tête nue' : '   Sans lunettes', tag: this.look[cat] ? 'Enlever' : 'Porté', action: () => { this.wear(cat, null); } });
    for (const id of list) {
      const it = ITEM[id];
      const worn = this.look[cat] === id, own = this.owned.has(id), tags = this.unpaid.has(id);
      const p = shop ? this.price(it, shop) : 0;
      out.push({
        label: `   ${it.name}`, tag: worn ? (tags ? 'Porté · non payé' : 'Porté') : own ? 'À vous' : shop ? formatMoney(p) : '',
        action: () => {
          if (worn) return false;
          if (own || !shop) { this.wear(cat, id); return; }
          if (this.steal) { this.wear(cat, id); this.unpaid.add(id); g.audio.click(); return; }
          if (g.money < p) { g.hud.toast('Pas assez d’argent. (Vous pouvez toujours l’enfiler sans payer…)'); g.audio.fail(); return false; }
          g.addMoney(-p); g.audio.cash();
          this.owned.add(id);
          g.stats.clothesBought = (g.stats.clothesBought || 0) + 1;
          this.wear(cat, id);
        },
      });
    }
    if (shop) {
      out.push({ label: this.steal ? 'Enfiler sans payer : oui (vol à l’étalage)' : 'Enfiler sans payer : non', tag: 'Changer', action: () => { this.steal = !this.steal; } });
      if (this.unpaid.size) out.push({ label: 'Payer ce que vous portez', price: this.unpaidTotal(), action: () => this.payAll(V.s) });
      const before = V.before;
      if (lookKey(before) !== this.key()) out.push({ label: 'Remettre votre tenue d’avant', tag: 'Annuler', action: () => { for (const sl of SLOTS) this.wear(sl, before[sl]); } });
    }
    return out;
  }

  // Each frame while the menu is open (the game is paused): he stands before
  // the mirror in his idle, the eye before him, coming slowly round.
  frame(dt) {
    const V = this.view, g = this.game, pl = g.player;
    if (!V) return;
    if (!g.interior || (V.shop && g.interiors.current !== V.shop)) { g.hud.closeShop(); return; }
    V.t += dt;
    const sp = V.spot;
    pl.x = sp.x; pl.z = sp.z; pl.heading = sp.heading;
    // (a calm idle: not the one that stretches a leg)
    const A = pl.h.avatar;
    if (A && A.curName !== 'idle_neutral_01' && A.curName !== 'idle_neutral_02' && A.play) A.play('idle_neutral_01', true);
    pl.h.animate(dt, 0, 'idle');
    pl.h.root.position.set(pl.x, 0, pl.z);
    pl.h.root.rotation.set(0, sp.heading, 0);
    const swing = Math.sin(V.t * 0.45) * 0.55 + (this.cat === 'shoes' ? 0.25 : 0);
    const a = sp.heading + swing;
    const r = this.cat === 'hat' || this.cat === 'glasses' ? 1.25 : this.cat === 'shoes' ? 1.9 : 2.5;
    const y = this.cat === 'hat' || this.cat === 'glasses' ? 1.62 : this.cat === 'shoes' ? 0.9 : 1.35;
    const ty = this.cat === 'hat' || this.cat === 'glasses' ? 1.6 : this.cat === 'shoes' ? 0.35 : 1.05;
    const cam = g.camera;
    cam.position.set(sp.x + Math.sin(a) * r, y, sp.z + Math.cos(a) * r);
    // (him a little left of the middle: the menu stands on the right)
    const side = 0.32 * r / 2.5;
    _v.set(sp.x + Math.cos(a) * side, ty, sp.z - Math.sin(a) * side);
    cam.up.set(0, 1, 0);
    cam.lookAt(_v);
    if (Math.abs(cam.fov - 40) > 0.05) { cam.fov = 40; cam.updateProjectionMatrix(); }
    if (g.cam) g.cam.fov = 40;
    // Nobody between the eye and him (shown again when the menu shuts).
    const ex = cam.position.x, ez = cam.position.z;
    for (const n of g.interiors.npcs || []) {
      const p = n.ped, r = p && p.h && p.h.root;
      if (!r) continue;
      const vx = sp.x - ex, vz = sp.z - ez, L2 = vx * vx + vz * vz;
      const t = Math.max(0, Math.min(1, ((p.x - ex) * vx + (p.z - ez) * vz) / L2));
      const d = Math.hypot(p.x - (ex + vx * t), p.z - (ez + vz * t));
      if (d < 0.75 || Math.hypot(p.x - ex, p.z - ez) < 1.2) { if (r.visible) { r.visible = false; V.hidden.add(r); } }
    }
  }
}
