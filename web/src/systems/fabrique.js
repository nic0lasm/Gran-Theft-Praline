// The business: an old dragée maker's to buy and run, as the businesses of
// GTA Online and the fronts of GTA 6. Raymond Brachet, rue de la
// Martinière, is closing on his debts; Lulu tells him once the story is
// under way (an SMS, then a row on his line). Bought, the workshop turns
// sugar and almonds into boxes of pink pralines, "façon Pralus" (the same
// stuff in a box that says Brachet), at so many a minute while there is
// sugar in the sacks. The business loop:
//  - supplies: bought from the ledger (the wholesaler delivers a few
//    minutes later, dear), or stolen: Raymond points at a wholesaler's van
//    unloading somewhere in town; take it (the driver phones the police
//    unless he is put down in time) and bring it to the yard before the
//    door;
//  - the boxes: carried off by the armful (the stolen-praline stock: Lulu,
//    the street deals), or sold in one go, dearer: a delivery to a buyer
//    across town in the workshop's pink van, boxes crushed with every hard
//    knock, now and then a BAC crew that notices it;
//  - upgrades: a second copper pan (faster);
//  - raids: with boxes piled up and the boss far away, the rivals (the
//    Baron's men, then the Guillotière crew) come to help themselves.
//    Raymond texts; inside, three armed men. Put them down in time, or lose
//    most of the stock and a part of the sugar.
//
// Interior NPC fields: n.fab (Raymond: never calls the police on his boss),
// n.thug (a raider: racket.js keeps them silent and off the hands-up code).

import { Ped } from './peds.js';
import { Vehicle, fitsAt } from '../entities/vehicle.js';
import { FAB_BOXES, FAB_SACKS } from './fabriqueDefs.js';
import { T } from '../world/grid.js';
import { makeRng, dist, dampAngle, clamp, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xfab41c);
const pick = (a) => a[Math.floor(rnd() * a.length)];

export const FAB_PRICE = 8000;
export const FAB_SUPPLY = 900; // (a full load from the wholesaler)
export const FAB_TURBINE = 4500;
const PROD_T = [36, 22]; // seconds a box, one pan / two
const SUP_PER_BOX = 2.5; // % of a full load
const STOLEN_SUP = 60; // % a stolen van brings
const SELL_K = 1.5; // a buyer pays this much more than Lulu
const SELL_MIN = 10;
const SELL_MAX = 40;
const RAID_MIN = 15;
const PAINT = 0xad1457; // (the workshop's van, Brachet pink)
const WHOLESALER = 0xf1efe9;

const BUYERS = [
  ['un traiteur de Villeurbanne', 'le traiteur'],
  ['une épicerie fine de la Croix-Rousse', 'l’épicier'],
  ['un pâtissier de Vaise qui fait ses tartes avec', 'le pâtissier'],
  ['le cousin de Lulu, marchand sur les marchés', 'le cousin de Lulu'],
  ['un grossiste qui monte à Paris ce soir', 'le grossiste'],
  ['un boulanger qui vend des brioches aux pralines « comme chez Pralus »', 'le boulanger'],
];
const RAY_HELLO = ['Bonjour patron. Les turbines tournent.', 'Ah, vous voilà. Le sucre prend bien aujourd’hui.', 'Patron. Goûtez-moi ça, c’est mieux que chez Pralus.'];
const RAY_DRY = 'Plus un grain de sucre, patron. Les turbines sont à l’arrêt.';
const THUG_SEEN = ['Tiens, le patron. Trop tard, c’est à nous maintenant.', 'C’est lui ! Fume-le !', 'On se sert, t’as un problème ?'];

// A raider in the workshop: leaning on the pallet, then at him with the gun.
function raidThink(I, n, dt) {
  const g = I.game, p = n.ped, pl = g.player;
  if (p.state === 'hands') p.state = 'post';
  const d = dist(p.x, p.z, pl.x, pl.z), face = Math.atan2(pl.x - p.x, pl.z - p.z);
  if ((n.calmT -= dt) > 0 && d > 2.5 && !(g.stats.shots > n.shots0)) {
    p.speed = 0;
    p.heading = dampAngle(p.heading, n.home.heading, 4, dt);
    return n.lead ? 'aim' : 'carry';
  }
  if (!n.woke) { n.woke = true; g.speech.say(p, n.lead ? THUG_SEEN[0] : pick(THUG_SEEN.slice(1)), { force: true }); }
  p.h.gun.visible = true;
  const see = g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
  if (!see || d > 10) { I.moveNpc(n, pl.x, pl.z, 3.4, dt); p.heading = dampAngle(p.heading, face, 8, dt); return 'run'; }
  p.speed = 0;
  p.heading = dampAngle(p.heading, face, 10, dt);
  n.shootCd -= dt;
  if (n.shootCd <= 0 && !pl.dead) {
    n.shootCd = 0.7 + rnd() * 0.8;
    const jo = g.partner && g.partner.indoorTarget(p);
    g.weapons.npcShoot(p, jo || pl, 0.24 * clamp(1.3 - d / 14, 0.45, 1.1));
  }
  return 'aim';
}

// Raymond: at his pans while they turn, else at the marble; down behind
// the table while there is shooting; facing the boss when he talks.
function raymondThink(I, n, dt) {
  const F = I.game.fabrique, p = n.ped, pl = I.game.player;
  if (!F) return 'idle';
  if (F.raid && F.raid.inside || I.alarmed) { p.speed = 0; return 'crouch'; }
  const B = I.current.B, work = F.owned && F.sup > 0 && F.prod < FAB_BOXES;
  const spot = work ? { x: B.ox - 4.5, z: B.oz + (n.alt ? 11.6 : 8.2), h: -Math.PI / 2 } : { x: B.ox - 2.2, z: B.oz + 9.3, h: Math.PI / 2 };
  if (work && F.turb2 && (n.swapT = (n.swapT || 0) - dt) <= 0) { n.swapT = 20; n.alt = !n.alt; }
  if (!I.moveNpc(n, spot.x, spot.z, 1.3, dt) && p.speed > 0) return 'walk';
  p.speed = 0;
  const dp = dist(p.x, p.z, pl.x, pl.z);
  p.heading = dampAngle(p.heading, n.giveT > 0 || dp < 2.6 ? Math.atan2(pl.x - p.x, pl.z - p.z) : spot.h, 4, dt);
  if (n.giveT > 0) { n.giveT -= dt; return 'give'; }
  return work ? 'work' : 'idle';
}

export class Fabrique {
  constructor(game) {
    this.game = game;
    this.owned = false;
    this.sup = 0; // % of a full load of sugar and almonds
    this.prod = 0; // finished boxes on the pallet
    this.turb2 = false;
    this.told = false;
    this.tellT = 420;
    this.prodT = 0;
    this.dryTold = false;
    this.order = null; // { t } the wholesaler's delivery on its way
    this.job = null; // a supply theft or a sale on the road
    this.raid = null; // the rivals at the door
    this.raidT = 1000;
    this.later = [];
    this.made = 0;
  }

  after(t, fn) { this.later.push({ at: this.game.time + t, fn }); }

  // ---- Save --------------------------------------------------------------------
  store() {
    return { owned: this.owned, sup: Math.round(this.sup * 10) / 10, prod: this.prod, turb2: this.turb2, told: this.told, made: this.made };
  }

  load(d) {
    this.owned = false; this.sup = 0; this.prod = 0; this.turb2 = false; this.told = false; this.made = 0;
    this.order = null; this.raid = null; this.later = [];
    this.tellT = 420; this.raidT = 900 + rnd() * 400; this.prodT = 0; this.dryTold = false;
    this.dropJob();
    if (!d) return;
    this.owned = !!d.owned;
    this.sup = clamp(+d.sup || 0, 0, 100);
    this.prod = clamp(Math.round(+d.prod || 0), 0, FAB_BOXES);
    this.turb2 = !!d.turb2;
    this.told = !!d.told;
    this.made = d.made || 0;
  }

  // Death, arrest: the job on the road falls; the workshop keeps turning.
  reset() {
    if (this.job) this.fail(this.job, null);
    if (this.raid && !this.raid.inside) this.raid.T = Math.min(this.raid.T, 60);
  }

  get door() {
    const s = this.shop;
    return s ? s.door : this.game.world.pois.fabrique;
  }

  get shop() {
    if (this._shop === undefined) this._shop = this.game.interiors.shops.find((s) => s.def.id === 'fabrique') || null;
    return this._shop;
  }

  // The yard before the door, on the road: where vans are left and loaded.
  get yard() {
    if (this._yard) return this._yard;
    const d = this.door, grid = this.game.grid;
    if (!d) return null;
    const q = grid.findNearest(d.x + d.nx * 3, d.z + d.nz * 3, (t, ix, iz) => t === T.ROAD && grid.distEdge[iz * grid.w + ix] >= 1.2 && grid.distEdge[iz * grid.w + ix] <= 2.4, 30);
    this._yard = q ? { x: q.x, z: q.z } : { x: d.x + d.nx * 4, z: d.z + d.nz * 4 };
    return this._yard;
  }

  ready() {
    const g = this.game, pl = g.player;
    return !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !(g.arrest && g.arrest.A) &&
      !(g.bounty && g.bounty.job && g.bounty.job.st !== 'offer') && !(g.deals && g.deals.job && g.deals.job.st !== 'offer') && !(g.racket && g.racket.V);
  }

  // ---- The game's tick -------------------------------------------------------------
  update(dt) {
    const g = this.game;
    if (this.later.length) {
      const due = this.later.filter((l) => l.at <= g.time);
      if (due.length) { this.later = this.later.filter((l) => l.at > g.time); for (const l of due) l.fn(); }
    }
    if (!this.owned) {
      if (this.told || g.missions.index < 1 || !this.ready()) return;
      if ((this.tellT -= dt) > 0) return;
      this.tell();
      return;
    }
    this.produce(dt);
    if (this.order && (this.order.t -= dt) <= 0) {
      this.order = null;
      this.sup = 100;
      this.dryTold = false;
      if (!g.player.dead) g.phone.text('Raymond Brachet', 'Le grossiste est passé : vingt sacs de sucre, les amandes de Valensole. Les turbines repartent.');
    }
    if (this.job) this.updateJob(this.job, dt);
    if (this.raid) this.updateRaid(dt);
    else this.scheduleRaid(dt);
  }

  produce(dt) {
    if (this.raid && this.raid.inside) return;
    const T0 = PROD_T[this.turb2 ? 1 : 0];
    this.prodT += dt;
    while (this.prodT >= T0) {
      this.prodT -= T0;
      if (this.sup <= 0 || this.prod >= FAB_BOXES) { this.prodT = 0; break; }
      this.prod++;
      this.made++;
      this.sup = Math.max(0, this.sup - SUP_PER_BOX);
      if (this.sup <= 0 && !this.dryTold && !this.game.player.dead) {
        this.dryTold = true;
        this.game.phone.text('Raymond Brachet', `${RAY_DRY} Commandez au grossiste depuis le registre, ou je vous trouve un camion à soulager.`);
      }
    }
  }

  tell() {
    const g = this.game, d = this.door;
    this.told = true;
    g.phone.text('Lulu', `Raymond Brachet, le dragéiste de la rue de la Martinière, ferme boutique : les dettes. ${formatMoney(FAB_PRICE)} les murs, les turbines et le savoir-faire, et Raymond reste pour une part. Des pralines roses comme chez Pralus, dans des boîtes à son nom : moi je les écoule. Fais-toi une affaire, mon grand.`,
      d ? { label: 'Itinéraire vers Dragées Brachet', act: () => g.phone.route(d, 'Dragées Brachet') } : null);
  }

  // Lulu's line, before he buys.
  phoneRow(phone) {
    const g = this.game, d = this.door;
    if (this.owned || !this.told || !d) return;
    phone.row('L’atelier de dragées à reprendre', `Raymond Brachet, rue de la Martinière · ${formatMoney(FAB_PRICE)}`, '➤', () => { phone.route(d, 'Dragées Brachet'); phone.close(); });
  }

  // Raymond on the phone (contacts, once the workshop is his).
  phoneCall(phone, say) {
    const g = this.game, d = this.door;
    if (!this.owned) { say('Raymond Brachet, dragées. L’atelier ? Passez rue de la Martinière.'); return; }
    if (this.raid && !this.raid.inside) say('Ils sont dans l’atelier, patron ! Venez !');
    else say(this.sup <= 0 ? RAY_DRY : `Les turbines tournent, patron. ${this.prod} boîte${this.prod > 1 ? 's' : ''} sur la palette, du sucre pour ${Math.round(this.sup)} %.`);
    if (d) phone.row('Itinéraire vers l’atelier', 'Rue de la Martinière', '➤', () => { phone.route(d, 'Dragées Brachet'); phone.close(); });
    if (this.sup < 100 && !this.order) phone.row('Commander au grossiste', 'Livré dans 3 minutes', formatMoney(FAB_SUPPLY), () => {
      phone.close();
      if (g.money < FAB_SUPPLY) { g.audio.fail(); g.hud.toast('Pas assez d’argent.'); return; }
      g.addMoney(-FAB_SUPPLY);
      this.order = { t: 180 };
      g.hud.toast('Raymond : « Le grossiste passe dans trois minutes. »');
    });
    if (!this.job && !g.interior && !g.missions.active) phone.row('Un camion de fournitures à soulager ?', 'Raymond connaît les tournées des grossistes', '⌖', () => { phone.close(); this.startSupply(null); });
    if (!this.job && this.prod >= SELL_MIN && !g.missions.active) phone.row(`Préparer une livraison (${Math.min(this.prod, SELL_MAX)} boîtes)`, 'La camionnette rose devant l’atelier', '€', () => { phone.close(); this.startSell(null, Math.min(this.prod, SELL_MAX)); });
  }

  // ---- Inside (interiors.js: def hooks) -----------------------------------------------------
  onEnter(s) {
    const g = this.game, B = s.current.B;
    const ray = this.raymond(s);
    if (ray) {
      ray.fab = true;
      ray.ped.speaker = 'Raymond';
      ray.think = raymondThink;
      ray.state = 'fab';
      this.after(1.2, () => {
        if (s.current !== this.shop || ray.ped.dead || this.raid) return;
        g.speech.say(ray.ped, this.owned ? (this.sup <= 0 ? RAY_DRY : pick(RAY_HELLO)) : 'Vous venez pour l’atelier ? Lulu m’a prévenu. Le registre est sur le bureau.', { force: true });
      });
    }
    this.refresh(B);
    if (this.raid) this.spawnRaiders(s);
  }

  onLeave() {
    if (this.raid && this.raid.inside) this.raid.inside = false;
  }

  raymond(s) {
    for (const n of s.npcs) if (n.name === 'Raymond Brachet') return n;
    return null;
  }

  refresh(B) {
    B.pallet.count = this.owned ? Math.min(FAB_BOXES, this.prod) : 0;
    B.sacks.count = this.owned ? Math.min(FAB_SACKS, Math.ceil(this.sup / 10)) : 2;
    B.turbines[1].pivot.visible = this.turb2;
    B.t2Base.visible = !this.turb2;
    const lines = this.owned
      ? [`Sucre et amandes : ${Math.round(this.sup)} %`, `Boîtes prêtes : ${this.prod} / ${FAB_BOXES}`, `Turbines : ${this.turb2 ? 2 : 1}`, this.order ? 'Grossiste : en route' : `Boîtes faites : ${this.made}`]
      : ['Atelier à vendre', `Murs, turbines, torréfacteur`, `${formatMoney(FAB_PRICE)}`, 'S’adresser à M. Brachet'];
    const key = lines.join('|');
    if (key !== this.slateKey) {
      this.slateKey = key;
      if (B.slate.material.map) B.slate.material.map.dispose();
      B.slate.material.map = B.board(lines, 'Dragées Brachet');
      B.slate.material.needsUpdate = true;
    }
  }

  indoor(s, dt) {
    const B = s.current.B;
    const on = this.owned && this.sup > 0 && this.prod < FAB_BOXES && !(this.raid && this.raid.inside);
    this.spin = (this.spin || 0) + dt * (on ? 1 : 0);
    B.turbines[0].pan.rotation.y = this.spin * 2.2;
    B.turbines[1].pan.rotation.y = this.spin * 2.2 + 1;
    B.drum.rotation.x = this.spin * 0.9;
    B.flame.emissiveIntensity = on ? 1.4 + Math.sin(s.time * 13) * 0.2 : 0;
    if ((this.refreshT = (this.refreshT || 0) - dt) <= 0) { this.refreshT = 0.5; this.refresh(B); }
    if (this.raid && this.raid.inside) this.checkRaiders(s);
    const ray = this.raymond(s);
    if (ray && this.owned && ray.ped.dead && !this.rayDeadTold) {
      this.rayDeadTold = true;
      s.game.hud.toast('Raymond est mort. Les turbines s’arrêtent le temps qu’un cousin de Lulu reprenne le métier.');
      this.sup = Math.max(0, this.sup - 20);
    }
  }

  deskLabel() {
    return this.owned ? 'Ouvrir le registre de l’atelier' : `Racheter l’atelier à Raymond (${formatMoney(FAB_PRICE)})`;
  }

  palletLabel() {
    return `Charger ${this.prod} boîte${this.prod > 1 ? 's' : ''} de pralines roses dans le sac`;
  }

  desk(s) {
    const g = this.game;
    if (!this.owned) { this.buy(s); return; }
    this.ledger(s);
    void g;
  }

  buy(s) {
    const g = this.game;
    if (this.raid) return;
    if (g.money < FAB_PRICE) { g.audio.fail(); g.hud.toast(`Raymond : « ${formatMoney(FAB_PRICE)}, pas un centime de moins. Revenez avec l’argent. »`); return; }
    s.doAction('Vous signez chez le notaire de Raymond (un ami à lui)…', 2, () => {
      g.addMoney(-FAB_PRICE);
      this.owned = true;
      this.sup = 40;
      this.prod = 0;
      this.raidT = 900 + rnd() * 400;
      g.stats.fabrique = 1;
      g.hud.big('DRAGÉES BRACHET', 'L’atelier est à vous', 4);
      g.hud.toast('Le registre (bureau) : fournitures, ventes, amélioration. La palette près de la porte : les boîtes prêtes. Raymond a son numéro dans vos contacts.');
      const ray = this.raymond(s);
      if (ray) { ray.giveT = 1.5; g.speech.say(ray.ped, 'Topez là, patron. Il me reste un peu de sucre : les turbines tournent déjà.', { force: true }); }
      this.refresh(s.current.B);
      g.persist();
    }, { anim: 'work', heading: -Math.PI / 2 });
  }

  // The ledger: the business menu.
  ledger(s) {
    const g = this.game, hud = g.hud, each = g.stock.price().each;
    const rows = [];
    if (this.sup < 100 && !this.order) rows.push({ label: 'Commander au grossiste (livré dans 3 minutes)', price: FAB_SUPPLY, action: () => {
      if (g.money < FAB_SUPPLY) { g.audio.fail(); hud.toast('Pas assez d’argent.'); return false; }
      g.addMoney(-FAB_SUPPLY);
      this.order = { t: 180 };
      hud.closeShop();
      hud.toast('Le grossiste livre dans trois minutes, rue de la Martinière.');
      return true;
    } });
    if (!this.job) rows.push({ label: 'Voler les fournitures : un camion de grossiste à soulager', price: 0, tag: 'Gratuit', action: () => { hud.closeShop(); this.startSupply(s); return true; } });
    if (!this.job && this.prod >= SELL_MIN) {
      const n = Math.min(this.prod, SELL_MAX);
      rows.push({ label: `Livrer ${n} boîtes à un acheteur (${Math.round(SELL_K * 100 - 100)} % de mieux que Lulu)`, price: -Math.round(n * each * SELL_K), action: () => { hud.closeShop(); this.startSell(s, n); return true; } });
    } else if (!this.job) rows.push({ label: `Livraison à un acheteur : il faut au moins ${SELL_MIN} boîtes`, price: 0, tag: '—', action: () => false });
    if (this.job) rows.push({ label: this.job.kind === 'sup' ? 'Le camion de fournitures vous attend' : 'La livraison est en cours', price: 0, tag: '—', action: () => false });
    if (!this.turb2) rows.push({ label: 'Faire installer une deuxième turbine en cuivre (production + 60 %)', price: FAB_TURBINE, action: () => {
      if (g.money < FAB_TURBINE) { g.audio.fail(); hud.toast('Pas assez d’argent.'); return false; }
      g.addMoney(-FAB_TURBINE);
      this.turb2 = true;
      hud.closeShop();
      hud.toast('Deux turbines : Raymond court de l’une à l’autre, et la palette se remplit plus vite.');
      this.refresh(s.current.B);
      g.persist();
      return true;
    } });
    const per = (60 / PROD_T[this.turb2 ? 1 : 0]).toFixed(1).replace('.', ',');
    hud.shop('Registre · Dragées Brachet', `Sucre et amandes : ${Math.round(this.sup)} % · ${this.prod} boîte${this.prod > 1 ? 's' : ''} sur la palette · ${per} boîtes par minute${this.sup <= 0 ? ' (à l’arrêt)' : ''}. Lulu les paie ${formatMoney(each)} pièce aujourd’hui.`, rows);
  }

  takeBoxes(s) {
    const g = this.game, n = this.prod;
    if (!n) return;
    s.doAction(`Vous chargez ${n} boîtes…`, Math.min(3, 0.8 + n * 0.04), () => {
      this.prod -= n;
      g.stock.add(n);
      g.stats.fabBoxes = (g.stats.fabBoxes || 0) + n;
      g.hud.toast(`${n} boîtes de pralines roses dans le sac (stock : ${g.stock.count}). Lulu les prend au comptoir, ou trouvez un client au téléphone.`);
      this.refresh(s.current.B);
      g.persist();
    }, { anim: 'loot', heading: Math.PI / 2 });
  }

  // ---- Supplies: a wholesaler's van to take ------------------------------------------------
  // A kerb 250-700 m from the workshop, out of the player's sight.
  kerbSpot(from, r0, r1, avoid = []) {
    const g = this.game, grid = g.grid, pl = g.player;
    for (let k = 0; k < 80; k++) {
      const a = rnd() * Math.PI * 2, r = r0 + rnd() * (r1 - r0);
      const q = grid.findNearest(from.x + Math.sin(a) * r, from.z + Math.cos(a) * r, (t, ix, iz) => t === T.ROAD && grid.distEdge[iz * grid.w + ix] >= 1.2 && grid.distEdge[iz * grid.w + ix] <= 2.0 && (!grid.reach || grid.reach[iz * grid.w + ix] !== 0), 14);
      if (!q) continue;
      if (dist(q.x, q.z, pl.x, pl.z) < 120 || avoid.some((p) => p && dist(q.x, q.z, p.x, p.z) < 150)) continue;
      if (g.vehicles.some((o) => dist(o.x, o.z, q.x, q.z) < 9)) continue;
      // Along the kerb: the road edge's gradient.
      const gx = grid.distE(q.x + 1, q.z) - grid.distE(q.x - 1, q.z), gz = grid.distE(q.x, q.z + 1) - grid.distE(q.x, q.z - 1);
      const h = Math.atan2(gz, -gx);
      if (!fitsAt('utilitaire', q.x, q.z, h, grid)) continue;
      const land = grid.landing(q.x + Math.sin(h + Math.PI / 2) * 2.6, q.z + Math.cos(h + Math.PI / 2) * 2.6, 6);
      if (!land) continue;
      return { x: q.x, z: q.z, h, walk: land, where: g.police.where(q.x, q.z) };
    }
    return null;
  }

  van(spot, paint) {
    const g = this.game;
    const v = new Vehicle('utilitaire', spot.x, spot.z, spot.h, paint);
    v.parked = true; v.mission = true; v.locked = false; v.needsWire = false;
    g.addVehicle(v);
    return v;
  }

  startSupply(s) {
    const g = this.game, pois = g.world.pois;
    if (this.job) return;
    const spot = this.kerbSpot(this.yard, 250, 700, [pois.commissariat]);
    if (!spot) { g.hud.toast('Raymond : « Pas de camion en vue aujourd’hui. Réessayez tout à l’heure. »'); return; }
    const v = this.van(spot, WHOLESALER);
    v.blink = 2;
    const back = { x: spot.x - Math.sin(spot.h) * 3.4, z: spot.z - Math.cos(spot.h) * 3.4 };
    const land = g.grid.landing(back.x, back.z, 6) || spot.walk;
    const p = new Ped(g, land.x, land.z, { persistent: true, outfit: { top: 0x2c4a6e, jacket: null, bottom: 0x2b2b2b, legs: 'pants', bag: null, hat: 0x2c4a6e, hairStyle: 'short', sleeves: 'short' } });
    p.speaker = 'Le livreur';
    p.brain = (q, dt) => this.courier(q, dt);
    g.peds.list.push(p);
    this.job = { kind: 'sup', st: 'steal', v, p, spot, back: land, t: 0, T: 600, called: false };
    g.phone.route(spot, 'le camion du grossiste');
    if (s) g.speech.say(this.raymond(s)?.ped, `Le camion des Sucreries du Rhône livre ${spot.where}. Le chauffeur décharge, les clés sont dessus. Ramenez-le devant la porte.`, { force: true });
    g.hud.toast(`Le camion du grossiste décharge ${spot.where} (${Math.round(dist(g.player.x, g.player.z, spot.x, spot.z))} m). Prenez-le et ramenez-le devant l’atelier.`);
  }

  // The wholesaler's driver: carrying sacks from the back of his van; on the
  // phone to the police when it goes without him.
  courier(p, dt) {
    const g = this.game, J = this.job, pl = g.player;
    if (!J || J.p !== p) { p.brain = null; p.persistent = false; p.anim = 'idle'; return; }
    const v = J.v;
    if (p.hurtBy || p.health < 50 || (g.input.aiming() && !pl.vehicle && dist(p.x, p.z, pl.x, pl.z) < 20)) {
      // (threatened: hands up then away)
      p.brain = null; p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 10; p.persistent = false;
      if (!J.called && !p.dead) { J.called = true; this.after(5, () => { if (!p.dead && p.health > 0 && !(p.rag && p.rag.ko)) this.copsCall(J, 'Le livreur a appelé la police.'); }); }
      return;
    }
    if (v.driver === 'player' || J.st !== 'steal') {
      // His van gone: he shouts, then the phone.
      p.speed = 0; p.anim = 'phone';
      p.heading = dampAngle(p.heading, Math.atan2(v.x - p.x, v.z - p.z), 6, dt);
      if (!J.shout) { J.shout = true; g.speech.say(p, 'Hé ! Mon camion ! Arrêtez-le !', { force: true }); }
      if ((J.callT = (J.callT ?? 3.5) - dt) <= 0 && !J.called) { J.called = true; this.copsCall(J, 'Le livreur des Sucreries du Rhône a appelé la police.'); }
      return;
    }
    // To the back doors, a sack on the shoulder to the pavement, and back.
    J.walkT = (J.walkT || 0) + dt;
    const at = J.walkT % 14 < 7 ? { x: v.x - Math.sin(v.heading) * (v.halfL + 0.7), z: v.z - Math.cos(v.heading) * (v.halfL + 0.7) } : J.spot.walk;
    const d = dist(p.x, p.z, at.x, at.z);
    p.h.setParcel(J.walkT % 14 >= 7);
    if (d < 0.7) { p.speed = 0; p.anim = J.walkT % 14 >= 7 ? 'carry' : 'idle'; return; }
    p.speed = 1.3; p.anim = J.walkT % 14 >= 7 ? 'carry' : 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(at.x - p.x, at.z - p.z), true, 1.5), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  }

  copsCall(J, msg) {
    const g = this.game;
    if (this.job !== J || g.player.dead) return;
    if (g.police.wanted < 1) { g.police.setWanted(1, J.v.x, J.v.z); g.hud.toast(msg); }
  }

  // ---- Sales: the pink van to a buyer ----------------------------------------------------
  startSell(s, n) {
    const g = this.game, pois = g.world.pois;
    if (this.job || this.prod < SELL_MIN) return;
    const y = this.yard;
    const dest = this.kerbSpot(y, 450, 1000, [pois.commissariat, y]);
    if (!dest) { g.hud.toast('Raymond : « Personne ne prend de commande aujourd’hui. »'); return; }
    // The van, before the door.
    const grid = g.grid;
    let v = null;
    for (let k = 0; k < 30 && !v; k++) {
      const q = grid.findNearest(y.x + (rnd() - 0.5) * k * 1.5, y.z + (rnd() - 0.5) * k * 1.5, (t, ix, iz) => t === T.ROAD && grid.distEdge[iz * grid.w + ix] >= 1.2 && grid.distEdge[iz * grid.w + ix] <= 2.4, 20);
      if (!q || g.vehicles.some((o) => dist(o.x, o.z, q.x, q.z) < 6)) continue;
      const gx = grid.distE(q.x + 1, q.z) - grid.distE(q.x - 1, q.z), gz = grid.distE(q.x, q.z + 1) - grid.distE(q.x, q.z - 1);
      const h = Math.atan2(gz, -gx);
      if (!fitsAt('utilitaire', q.x, q.z, h, grid)) continue;
      v = this.van({ x: q.x, z: q.z, h }, PAINT);
      if (v) v.playerOwned = true; // (his own van: no theft)
    }
    if (!v) { g.hud.toast('Raymond : « La rue est encombrée, pas moyen de garer la camionnette. »'); return; }
    this.prod -= n;
    const [who, short] = pick(BUYERS);
    const each = g.stock.price().each;
    this.job = { kind: 'sell', st: 'load', v, n, n0: n, each, who, short, dest, t: 0, T: 900, h0: v.health, lost: 0, bac: rnd() < 0.3, bacAt: 0.35 + rnd() * 0.3, d0: dist(y.x, y.z, dest.x, dest.z) };
    if (s) this.refresh(s.current.B);
    g.hud.toast(`Raymond charge ${n} boîtes dans la camionnette rose devant la porte. Pour ${who}, ${dest.where}. Roulez doucement : chaque choc en casse.`);
    g.persist();
  }

  // ---- The jobs on the road ----------------------------------------------------------------
  updateJob(J, dt) {
    const g = this.game, pl = g.player, v = J.v;
    J.t += dt;
    if (v.dead || v.removed) { this.fail(J, J.kind === 'sup' ? 'Le camion du grossiste est perdu.' : `La camionnette est perdue, et les ${J.n} boîtes avec.`); return; }
    if (J.t > J.T && pl.vehicle !== v) { this.fail(J, J.kind === 'sup' ? 'Le livreur est reparti avec son camion.' : 'L’acheteur ne vous attend plus. Raymond récupère la camionnette.', true); return; }
    const inVan = pl.vehicle === v && v.driver === 'player';
    if (J.kind === 'sup') {
      if (J.st === 'steal' && inVan) {
        J.st = 'drive';
        v.blink = 0;
        g.phone.route(this.yard, 'Dragées Brachet');
        g.hud.toast('Le camion est à vous : direction l’atelier, rue de la Martinière.');
      }
      if (J.st === 'drive' && inVan && dist(v.x, v.z, this.yard.x, this.yard.z) < 9 && v.speed < 2.5) this.deliverSupply(J);
      return;
    }
    // The sale.
    if (J.st === 'load' && inVan) {
      J.st = 'drive';
      g.phone.route(J.dest, J.short);
      g.hud.toast(`${J.n} boîtes à bord. ${J.short[0].toUpperCase() + J.short.slice(1)} attend ${J.dest.where}.`);
    }
    if (J.st !== 'drive') return;
    // Hard knocks crush boxes (what was lost of the van's health).
    const k = Math.max(0, (J.h0 - v.health) / v.maxHealth);
    const lost = Math.min(J.n0, Math.floor(k * J.n0 * 1.4));
    if (lost > J.lost) {
      const more = lost - J.lost;
      J.lost = lost; J.n = J.n0 - lost;
      g.hud.toast(J.n > 0 ? `Ça a cogné à l’arrière : ${more} boîte${more > 1 ? 's' : ''} écrasée${more > 1 ? 's' : ''}, il en reste ${J.n}.` : 'Plus une boîte entière à l’arrière…');
      if (J.n <= 0) { this.fail(J, 'Toute la marchandise est écrasée. L’acheteur ne paiera rien.'); return; }
    }
    // A BAC crew notices the pink van, half-way.
    const dd = dist(v.x, v.z, J.dest.x, J.dest.z);
    if (J.bac && !J.bacDone && inVan && dd < J.d0 * (1 - J.bacAt)) {
      J.bacDone = true;
      if (g.police.wanted < 2) { g.police.setWanted(2, v.x, v.z); g.hud.toast('Une voiture banalisée de la BAC s’intéresse à la camionnette rose… Semez-les avant de livrer.'); }
    }
    if (inVan && dd < 10 && v.speed < 2.5) {
      if (g.police.wanted > 0) { if (!J.hot) { J.hot = true; g.hud.toast(`${J.short[0].toUpperCase() + J.short.slice(1)} ne veut pas de la police devant chez lui : semez-la d’abord.`); } return; }
      this.deliverSale(J);
    }
  }

  deliverSupply(J) {
    const g = this.game, pl = g.player;
    this.job = null;
    g.hud.fade(1.2, () => {
      if (pl.vehicle === J.v) pl.exitVehicle(true);
      g.removeVehicle(J.v);
      this.releaseCourier(J);
      this.sup = Math.min(100, this.sup + STOLEN_SUP);
      this.dryTold = false;
      g.stats.fabSupplies = (g.stats.fabSupplies || 0) + 1;
      g.hud.big('FOURNITURES LIVRÉES', `Sucre et amandes : ${Math.round(this.sup)} %`, 3);
      g.hud.waypoint = null;
      g.persist();
    });
  }

  deliverSale(J) {
    const g = this.game, pl = g.player;
    this.job = null;
    const cash = Math.round(J.n * J.each * SELL_K);
    g.hud.fade(1.2, () => {
      if (pl.vehicle === J.v) pl.exitVehicle(true);
      g.removeVehicle(J.v);
      g.addMoney(cash);
      g.stats.fabSold = (g.stats.fabSold || 0) + J.n;
      g.stats.boxesSold = (g.stats.boxesSold || 0) + J.n;
      g.hud.big('LIVRAISON RÉUSSIE', `${J.n} boîtes à ${J.short} : ${formatMoney(cash)}`, 4);
      g.hud.waypoint = null;
      g.persist();
    });
  }

  fail(J, msg, quiet = false) {
    const g = this.game, pl = g.player;
    if (this.job !== J) return;
    this.job = null;
    const v = J.v;
    // The van stays where it is (a wreck, or parked), no longer a mission's.
    if (v && !v.removed) {
      v.mission = false;
      if (pl.vehicle !== v && dist(v.x, v.z, pl.x, pl.z) > 80 && !v.dead) g.removeVehicle(v);
    }
    // (the boxes of a sale that never left the yard go back on the pallet)
    if (J.kind === 'sell' && J.st === 'load' && v && !v.dead) this.prod = Math.min(FAB_BOXES, this.prod + J.n);
    this.releaseCourier(J);
    if (msg && !quiet) g.hud.toast(msg);
    else if (msg) g.phone.text('Raymond Brachet', msg);
  }

  releaseCourier(J) {
    const p = J.p;
    if (!p || p.removed) return;
    if (p.brain) { p.brain = null; p.anim = 'idle'; }
    p.persistent = false;
    if (p.h.setParcel) p.h.setParcel(false);
    if (dist(p.x, p.z, this.game.player.x, this.game.player.z) > 90) p.remove();
  }

  dropJob() {
    const J = this.job;
    this.job = null;
    if (!J) return;
    if (J.v && !J.v.removed) J.v.mission = false;
    this.releaseCourier(J);
  }

  // ---- Raids -----------------------------------------------------------------------------
  scheduleRaid(dt) {
    const g = this.game, pl = g.player, d = this.door;
    if (this.prod < RAID_MIN || !d || !this.ready() || this.job) return;
    if (dist(pl.x, pl.z, d.x, d.z) < 250) return;
    if ((this.raidT -= dt) > 0) return;
    this.raidT = 900 + rnd() * 500;
    this.raid = { T: 210, men: [{ down: false }, { down: false }, { down: false }], inside: false, told: false };
    const who = g.racket ? g.racket.rival() : 'le Baron';
    g.phone.text('Raymond Brachet', `Patron ! Trois types ${who === 'le Baron' ? 'du Baron' : 'de la Guillotière'} sont entrés à l’atelier, armés. Ils chargent les boîtes ! Je suis caché derrière le marbre. Venez vite !`,
      { label: 'Itinéraire vers l’atelier', act: () => g.phone.route(d, 'Dragées Brachet') });
    g.hud.toast(`SMS de Raymond : l’atelier est attaqué (${Math.round(dist(pl.x, pl.z, d.x, d.z))} m). ${this.prod} boîtes en jeu.`);
    g.phone.route(d, 'Dragées Brachet');
  }

  updateRaid(dt) {
    const g = this.game, R = this.raid;
    if (R.inside) return;
    g.hud.timer && !g.missions.active && g.hud.timer(R.T);
    if ((R.T -= dt) > 0) return;
    this.raid = null;
    if (!g.missions.active) g.hud.timer(null);
    const took = Math.ceil(this.prod * 0.7);
    this.prod -= took;
    this.sup = Math.max(0, this.sup - 30);
    g.stats.fabRaided = (g.stats.fabRaided || 0) + 1;
    if (!g.player.dead) g.phone.text('Raymond Brachet', `Ils sont repartis avec ${took} boîtes et des sacs de sucre. Personne n’est venu, patron… Il faudra mieux nous défendre.`);
    g.persist();
  }

  spawnRaiders(s) {
    const g = this.game, B = s.current.B, R = this.raid;
    if (!R || R.inside) return;
    R.inside = true;
    if (!g.missions.active) g.hud.timer(null);
    const spots = [[5.5, 4.9, Math.PI], [2.0, 9.4, Math.PI * 0.8], [-2.6, 13.4, Math.PI]];
    let i = 0;
    for (const m of R.men) {
      if (m.down) { i++; continue; }
      const [lx, lz, h] = spots[i];
      const p = new Ped(g, B.ox + lx, B.oz + lz, { persistent: true, outfit: { skin: [0xe0b090, 0xc8946c, 0x8d5a3b][i], hair: 0x1a1410, top: [0x1b1d22, 0x3a3328, 0x24323e][i], bottom: 0x22262e, shoes: 0x111111, hat: null, legs: 'pants', sleeves: 'long', hood: true } });
      p.managed = true;
      p.heading = h;
      p.health = p.maxHealth = 90;
      p.speaker = i === 0 ? 'Le chef' : 'Un pilleur';
      p.h.gun.visible = i === 0;
      g.peds.list.push(p);
      s.npcs.push({ ped: p, role: 'thug', thug: true, state: 'thug', think: raidThink, home: { x: p.x, z: p.z, heading: h }, timer: 0, calmT: 1.2 + i * 0.5, shootCd: 0.8 + i * 0.4, shots0: g.stats.shots || 0, lead: i === 0, man: m });
      i++;
    }
    g.hud.toast('Trois pilleurs dans l’atelier, occupés à charger vos boîtes. Ils ne vous ont pas encore vu…');
  }

  checkRaiders(s) {
    const g = this.game, R = this.raid;
    let left = 0;
    for (const n of s.npcs) {
      if (!n.thug || !n.man) continue;
      const p = n.ped;
      if (!n.man.down && (p.dead || p.removed || p.health <= 0)) n.man.down = true;
    }
    for (const m of R.men) if (!m.down) left++;
    if (left) return;
    this.raid = null;
    g.stats.fabDefended = (g.stats.fabDefended || 0) + 1;
    g.hud.big('ATELIER DÉFENDU', `Les ${this.prod} boîtes sont sauves`, 3);
    const ray = this.raymond(s);
    if (ray && !ray.ped.dead) this.after(1.4, () => { if (s.current === this.shop && !ray.ped.dead) g.speech.say(ray.ped, 'Merci, patron… J’ai cru qu’ils allaient tout prendre. Je vous fais une fournée de plus.', { force: true }); });
    this.prod = Math.min(FAB_BOXES, this.prod + 6);
    this.raidT = 1100 + rnd() * 500;
    g.persist();
  }

  // ---- Map --------------------------------------------------------------------------------
  drawMinimap(dot, flash) {
    const J = this.job, d = this.door;
    if (d && (this.owned || this.told)) dot(d.x, d.z, 4.2, this.raid ? (flash ? '#ff3030' : '#ffffff') : this.owned ? '#e0507f' : '#7a3550', '#000');
    if (!J) return;
    if (J.kind === 'sup' && J.st === 'steal' && !J.v.removed) dot(J.v.x, J.v.z, 4.5, flash ? '#ffd54f' : '#ffffff', '#000');
    if (J.kind === 'sell' && J.st === 'load' && !J.v.removed) dot(J.v.x, J.v.z, 4.5, '#e0507f', '#fff');
    if (J.kind === 'sell' && J.st === 'drive') dot(J.dest.x, J.dest.z, 5, flash ? '#3ddc84' : '#ffffff', '#000');
  }
}
