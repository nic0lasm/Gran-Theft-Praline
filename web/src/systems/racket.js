// The racket: protection money from the shopkeepers, the gangster's steady
// income of the films and of GTA's crime families. Behind the till of an
// independent shop (a boutique, a shoe shop, a jeweller, a bouchon), Y puts
// the deal to the owner: so much a day, and nothing happens to the window.
// He says no, of course. What changes his mind is fear: a gun held on him,
// a shot into the shelves, a fist, the guard put on the floor, Jo at the
// door, a balaclava, the shops of the quarter that already pay. Enough of
// it and he gives in: the first envelope at once, then one a day (game
// days), kept for him under the till up to three days. Too long, too far,
// or not frightened enough: he throws him out and calls the police. Some
// keep a pump gun under the counter. Chains: the manager has no hand on the
// till.
//
// The shops that pay are his: a green mark on the map, a round of the
// envelopes on Lulu's line. Rob one, or kill its owner, and it pays no
// more. Now and then the rivals (the Baron's men while the Baron is free)
// come to take one of them over: the owner texts, two armed men wait in
// the shop. Put them down in time and the shop pays double that day; let
// the time run out and it pays the rivals.
//
// Interior NPC fields: n.pitch (the owner while the deal is put),
// n.racket (an owner who pays: he does not call the police on him),
// n.thug (a rival's man).

import * as THREE from 'three';
import { Ped } from './peds.js';
import { MISSIONS } from './missions.js';
import { makeRng, hashString, dist, dampAngle, clamp, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x7ac4e7);

const CHAINS = new Set(['mcdo', 'starbucks', 'hm', 'monoprix', 'fnac', 'sephora', 'orange', 'courir', 'tourisme']);
const LOCAL = new Set(['bouchon', 'boulange', 'pharmacie', 'tabac', 'fitness']);
const RATES = { quartier: [60, 140], boutique: [80, 180], bijoux: [180, 320] };
const NAMES = ['Perret', 'Giraud', 'Benali', 'Chambon', 'Mercier', 'Vial', 'Ferrero', 'Nguyen', 'Bonnet', 'Royer', 'Cohen', 'Marchand', 'Rivière', 'Gauthier', 'Haddad', 'Lambert', 'Brunet', 'Morel', 'Dumas', 'Bertholon'];
const DAYS_KEPT = 3; // (envelopes waiting under the till, at most)
const PITCH_T = 45;

const PITCH = [
  'Joli commerce. Ce serait dommage qu’il lui arrive quelque chose.',
  'Le quartier change de main. À partir d’aujourd’hui, c’est moi qui veille sur votre vitrine.',
  'Une vitrine, ça casse vite, vous savez. Moi, je peux faire en sorte que non.',
  'Vous payez quelqu’un pour être tranquille ? Maintenant, c’est moi.',
];
const NO = ['Je ne vois pas de quoi vous parlez.', 'Je ne donne rien à personne. Sortez.', 'Vous vous croyez où, là ?', 'J’ai une assurance, monsieur.'];
const WAVER = ['Écoutez… je ne veux pas d’ennuis.', 'Vous n’allez pas faire ça… pas ici…', 'Attendez, attendez, on peut discuter…', 'Doucement… pensez à mes clients…'];
const YES = ['D’accord, d’accord ! Combien ?', 'C’est bon… vous l’aurez, votre argent.', 'Arrêtez ! Je paierai, je paierai !'];
const OUT = ['Sortez de mon magasin ! J’appelle la police !', 'Dehors ! La police va entendre parler de vous !', 'Allez-vous-en, ou j’appelle le 17 !'];
const PAY = ['Tenez. Tout y est, comptez pas.', 'C’est tout ce que j’ai mis de côté…', 'Voilà. Et ne revenez pas avant demain.', 'Prenez, et laissez-moi travailler.'];
const HELLO = ['Ah… c’est vous.', 'Bonjour… Je vous attendais.', 'Encore vous…'];
const HURT = ['Aïe ! Arrêtez !', 'Pas la tête, pas la tête !', 'Vous êtes malade !'];
const CHAIN_NO = 'Je ne suis que le gérant, monsieur. La caisse remonte au siège tous les soirs. Allez voir le siège.';

function pick(a) { return a[Math.floor(rnd() * a.length)]; }

// The owner while the deal is put: hands up with a gun on him, else facing
// him; the envelope held out.
function pitchThink(I, n, dt) {
  const R = I.game.racket, p = n.ped, pl = I.game.player;
  if (!R) return 'idle';
  p.speed = 0;
  p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 5, dt);
  if (n.giveT > 0) { n.giveT -= dt; return 'give'; }
  if (p.state === 'hands') { p.timer -= dt; if (p.timer <= 0) p.state = 'post'; return 'hands'; }
  return n.pitch && n.pitch.fear > n.pitch.need * 0.55 ? 'crouch' : 'idle';
}

// A rival's man in the shop: leaning on the counter over the owner, then on
// him with the gun.
function thugThink(I, n, dt) {
  const g = I.game, p = n.ped, pl = g.player;
  if (p.state === 'hands') p.state = 'post';
  const d = dist(p.x, p.z, pl.x, pl.z), face = Math.atan2(pl.x - p.x, pl.z - p.z);
  if ((n.calmT -= dt) > 0 && d > 2.5 && !(g.stats.shots > n.shots0)) {
    p.speed = 0;
    p.heading = dampAngle(p.heading, n.home.heading, 4, dt);
    return n.lean ? 'idle' : 'smoke';
  }
  if (!n.woke) { n.woke = true; if (g.speech) g.speech.say(p, n.lead ? `T’es qui, toi ? ${g.racket.rival(true)} t’envoie pas, si ?` : 'C’est lui ! Fume-le !', { force: true }); }
  p.h.gun.visible = true;
  const see = g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
  if (!see || d > 9) { I.moveNpc(n, pl.x, pl.z, 3.4, dt); p.heading = dampAngle(p.heading, face, 8, dt); return 'run'; }
  p.speed = 0;
  p.heading = dampAngle(p.heading, face, 10, dt);
  n.shootCd -= dt;
  if (n.shootCd <= 0 && !pl.dead) {
    n.shootCd = rnd.range(0.7, 1.4);
    const jo = g.partner && g.partner.indoorTarget(p);
    g.weapons.npcShoot(p, jo || pl, 0.26 * clamp(1.3 - d / 14, 0.45, 1.1));
  }
  return 'aim';
}

export class Racket {
  constructor(game) {
    this.game = game;
    this.recs = new Map(); // key → { k, label, x, z, rate, due, at, name }
    this.lost = {}; // key → 'rival' | 'robbed' | 'dead' (harder to win back)
    this.P = null; // the deal being put
    this.V = null; // a rivals' visit
    this.call = null; // a police call on the way
    this.told = false;
    this.tellT = 300;
    this.visitT = rnd.range(540, 900);
    this.helpText = null;
    this.later = []; // (lines and moments on the game's clock, not the page's)
  }

  after(t, fn) { this.later.push({ at: this.game.time + t, fn }); }

  // ---- Save --------------------------------------------------------------------
  store() {
    return { recs: [...this.recs.values()], lost: this.lost, told: this.told };
  }

  load(d) {
    this.recs.clear();
    this.lost = {};
    this.told = false;
    this.P = null; this.V = null; this.call = null; this.later = [];
    this.tellT = 300; this.visitT = rnd.range(540, 900);
    if (!d) return;
    for (const r of d.recs || []) if (r && r.k) this.recs.set(r.k, r);
    this.lost = d.lost || {};
    this.told = !!d.told;
  }

  // Death, arrest: the deal in hand falls; the shops still pay.
  reset() {
    if (this.P) this.endPitch();
    this.call = null;
    this.helpText = null;
  }

  // ---- Who pays ----------------------------------------------------------------
  key(shop) { return `${Math.round(shop.door.x)}:${Math.round(shop.door.z)}`; }

  kindOf(shop) {
    if (!shop || shop.def.home || shop.club || shop.bank) return null;
    if (shop.clothes) return shop.clothes.kind === 'chain' ? 'chain' : 'boutique';
    if (shop.jewel) return 'bijoux';
    if (LOCAL.has(shop.def.id)) return 'quartier';
    if (CHAINS.has(shop.def.id)) return 'chain';
    return null;
  }

  // The owner's own nature, the same at every visit (by the door).
  traits(shop) {
    const k = this.key(shop), r = makeRng(hashString(k) ^ 0x5ac3), kind = this.kindOf(shop);
    const [a, b] = RATES[kind] || RATES.boutique;
    return {
      nerve: clamp(0.35 + r() * 0.55 + (kind === 'bijoux' ? 0.12 : 0), 0.3, 1),
      gun: r() < (kind === 'bijoux' ? 0.3 : 0.15),
      baron: r() < 0.4,
      rate: Math.round((a + r() * (b - a)) / 5) * 5,
      name: NAMES[Math.floor(r() * NAMES.length)],
      female: r() < 0.45,
    };
  }

  label(shop) { return shop.door.label || (shop.clothes && shop.clothes.name) || 'la boutique'; }

  // Hours of the game's calendar, from a fixed day.
  hours() {
    const s = this.game.sky;
    return Math.floor(s.date.getTime() / 86400000) * 24 + s.time;
  }

  accrue(rec) {
    const now = this.hours();
    if (now > rec.at) rec.due = Math.min(rec.rate * DAYS_KEPT, rec.due + (rec.rate * (now - rec.at)) / 24);
    rec.at = now;
  }

  get pending() {
    let s = 0;
    for (const r of this.recs.values()) { this.accrue(r); s += Math.floor(r.due); }
    return s;
  }

  // The rivals: the Baron's men while he is free, then a crew from across
  // the Rhône.
  rival(cap) {
    const free = this.game.missions.index < MISSIONS.length;
    const s = free ? 'le Baron' : 'la bande de la Guillotière';
    return cap ? s[0].toUpperCase() + s.slice(1) : s;
  }

  // (interiors.js: an owner who pays, or is having the deal put to him, does
  // not call the police on him)
  silent(n) {
    if (n.pitch || n.racket || n.thug) return true;
    // (the staff of a shop that pays, or while the deal is put, keep their
    // heads down: the customers and the guard are another matter)
    const I = this.game.interiors;
    return n.role !== 'customer' && n.role !== 'guard' && !!I.current && (!!this.P || this.recs.has(this.key(I.current)));
  }

  // The owner behind the till, the one who decides.
  owner(I) {
    for (const n of I.npcs) if (n.role === 'cashier' && !n.ped.removed) return n;
    return null;
  }

  ownerName(shop) {
    const t = this.traits(shop);
    return `${t.female ? 'Mme' : 'M.'} ${t.name}`;
  }

  // (interiors.spawnNpcs: the owner of an independent shop is the same
  // person at every visit, a man or a woman by the door)
  dressOwner(shop, outfit) {
    const kind = this.kindOf(shop);
    if (!kind || kind === 'chain') return;
    const f = this.traits(shop).female;
    if (outfit.female === f) return;
    outfit.female = f;
    if (f) { outfit.beard = false; outfit.stubble = false; if (['bald', 'buzz'].includes(outfit.hairStyle)) outfit.hairStyle = 'long'; }
    else { outfit.lipstick = null; if (['bun', 'ponytail'].includes(outfit.hairStyle)) outfit.hairStyle = 'short'; if (outfit.legs === 'skirt') outfit.legs = 'pants'; }
  }

  // ---- Indoors (interiors.update) -------------------------------------------------
  onEnter(shop) {
    const g = this.game, I = g.interiors;
    const kind = this.kindOf(shop);
    this.enteredAt = g.time;
    if (!kind) return;
    const n = this.owner(I), rec = this.recs.get(this.key(shop));
    if (n) n.ped.speaker = kind === 'chain' ? (n.ped.outfit && n.ped.outfit.female ? 'La gérante' : 'Le gérant') : this.ownerName(shop);
    if (rec && n) {
      n.racket = true;
      this.accrue(rec);
      if (!(this.V && this.V.k === rec.k)) this.after(1.4, () => { if (I.current === shop && !n.ped.dead) g.speech.say(n.ped, pick(HELLO), { force: true }); });
    }
    if (this.V && this.V.k === this.key(shop)) this.spawnThugs(shop);
  }

  onLeave(shop) {
    if (this.P && this.P.shop === shop) this.refuse(true);
  }

  // A hold-up or a smashed counter in a shop that pays.
  robbed(shop) {
    const rec = shop && this.recs.get(this.key(shop));
    if (!rec) return;
    this.recs.delete(rec.k);
    this.lost[rec.k] = 'robbed';
    this.game.hud.toast(`Vous dévalisez un commerce que vous protégez : ${rec.name} ne vous paiera plus.`);
  }

  // Each frame inside a shop: the deal, the envelope, the rivals.
  indoor(dt) {
    const g = this.game, I = g.interiors, shop = I.current, pl = g.player;
    this.helpText = null;
    if (!shop) return;
    const kind = this.kindOf(shop);
    if (!kind) return;
    if (this.V && this.V.k === this.key(shop)) this.updateVisit(shop);
    if (this.P) { this.updatePitch(dt); return; }
    const n = this.owner(I), k = this.key(shop), rec = this.recs.get(k);
    if (!n) return;
    if (rec && n.ped.dead) {
      this.recs.delete(k); this.lost[k] = 'dead';
      g.hud.toast(`${rec.name} est mort : plus d’enveloppe à ramasser ici.`);
      return;
    }
    if (n.ped.dead || pl.dead || pl.busy || pl.vehicle || (g.pool && g.pool.on) || I.action || I.meter) return;
    if (this.V && this.V.k === k && this.V.men.some((m) => !m.down)) return;
    const d = dist(pl.x, pl.z, n.ped.x, n.ped.z);
    if (d > 3.4 || n.state === 'armed' || n.state === 'flee') return;
    if (rec) {
      this.accrue(rec);
      if (rec.due < 1) return;
      this.helpText = `Y : ramasser l’enveloppe (${formatMoney(Math.floor(rec.due))})`;
      if (g.input.hit('KeyY')) this.collect(shop, rec, n);
      return;
    }
    if (I.alarmed && n.state !== 'cower' && n.state !== 'post') return;
    this.helpText = kind === 'chain' ? 'Y : proposer votre protection au gérant' : 'Y : proposer votre « protection »';
    if (g.input.hit('KeyY')) this.start(shop, n, kind);
  }

  // Shown after the room's own prompts (interiors.update calls it last).
  showHelp() {
    const h = this.game.hud;
    if (!this.helpText) return;
    if (h.helpSet && h.helpText) { if (!h.helpText.includes('Y :')) h.help(`${h.helpText} · ${this.helpText}`); }
    else h.help(this.helpText);
  }

  // ---- The deal ------------------------------------------------------------------------
  start(shop, n, kind) {
    const g = this.game, I = g.interiors, pl = g.player, p = n.ped;
    pl.heading = Math.atan2(p.x - pl.x, p.z - pl.z);
    pl.gest = 'talk'; pl.gestT = 1.6;
    g.speech.say(pl, pick(PITCH), { force: true });
    if (kind === 'chain') {
      this.after(1.8, () => { if (I.current === shop && !p.dead) g.speech.say(p, CHAIN_NO, { force: true }); });
      if (!g.stats.racketChainTold) { g.stats.racketChainTold = 1; this.after(3.6, () => g.hud.toast('Les chaînes ne paient pas : visez les boutiques indépendantes, les bijoutiers, les bouchons.')); }
      return;
    }
    const t = this.traits(shop), k = this.key(shop);
    // What frightens him before a word more: the name he has made round here,
    // Jo at the door, the balaclava, the police after him.
    let near = 0;
    for (const r of this.recs.values()) if (dist(r.x, r.z, shop.door.x, shop.door.z) < 450) near++;
    let fear = 0.08 + Math.min(0.3, near * 0.08);
    const jo = g.partner && g.partner.indoor === shop && g.partner.active;
    if (jo) fear += 0.15;
    if (pl.h.maskOn) fear += 0.1;
    if (g.police.wanted >= 2) fear += 0.1;
    if (this.lost[k] === 'cowed') fear += 0.4;
    const need = clamp(t.nerve + (this.lost[k] && this.lost[k] !== 'cowed' ? 0.15 : 0), 0.3, 1.15);
    this.P = {
      shop, n, k, t, kind, fear, need, time: 0, stage: 0, hp: p.health, shots: g.stats.shots || 0,
      guards: I.npcs.filter((m) => m.role === 'guard' && !m.ped.dead).map((m) => m.ped),
      name: p.speaker, seen: false, gunTried: false, paying: 0, lineT: 1.6,
    };
    n.pitch = this.P;
    n.think = pitchThink;
    n.state = 'racket';
    if (p.state !== 'hands') p.state = 'post';
    if (!g.stats.racketTold) { g.stats.racketTold = 1; this.after(2.2, () => g.hud.toast('Il refuse ? Faites-lui peur : arme pointée, un coup de feu dans les rayons, un coup de poing, le vigile à terre… La barre doit se remplir avant qu’il vous mette dehors.')); }
  }

  updatePitch(dt) {
    const g = this.game, I = g.interiors, pl = g.player, P = this.P, n = P.n, p = n.ped;
    if (I.current !== P.shop) { this.endPitch(); return; }
    if (p.dead || p.removed) {
      g.hud.progress(null);
      g.hud.toast('Mort, il ne paiera personne.');
      this.lost[P.k] = 'dead';
      this.endPitch();
      return;
    }
    if (P.paying) {
      P.paying -= dt;
      if (P.paying <= 0) this.accept();
      return;
    }
    if (n.state === 'armed') { this.endPitch(); return; } // (the pump gun: interiors.js runs him now)
    P.time += dt;
    const d = dist(pl.x, pl.z, p.x, p.z);
    // A gun on him.
    const fwd = g.camera.getWorldDirection(this._v || (this._v = new THREE.Vector3()));
    const fl = Math.hypot(fwd.x, fwd.z) || 1, dx = p.x - pl.x, dz = p.z - pl.z;
    const aimed = g.input.aiming() && pl.weapon !== 'fists' && !pl.busy && d < 9 && ((pl.aimTarget && pl.aimTarget.target === p) || (dx * fwd.x + dz * fwd.z) / ((d || 1) * fl) > 0.95);
    if (aimed) {
      P.fear += dt * 0.42;
      p.state = 'hands'; p.timer = 0.6;
      if (!P.gunSeen) {
        P.gunSeen = true;
        if (I.npcs.some((m) => (m.role === 'customer' || m.role === 'guard') && !m.ped.dead)) { P.seen = I.npcs.some((m) => m.role === 'customer' && !m.ped.dead); I.alarm(1, 'racket'); }
        // (the pump gun under the counter, before the fear gets to him)
        const till = n.till;
        if (P.t.gun && till && !till.armed && P.fear < P.need * 0.6) {
          P.gunTried = true;
          this.after(0.9, () => {
            if (this.P !== P || p.dead || till.armed) return;
            this.endPitch();
            I.armClerk(till);
            this.lost[P.k] = 'cowed'; // (once he has given up his gun, he gives up the rest)
          });
        }
      }
    } else P.fear = Math.max(0, P.fear - dt * 0.03);
    // A shot into the shelves.
    const shots = g.stats.shots || 0;
    if (shots > P.shots) {
      P.fear += 0.28 * Math.min(3, shots - P.shots);
      P.shots = shots;
      P.seen = P.seen || I.npcs.some((m) => m.role === 'customer');
    }
    // A blow.
    if (p.health < P.hp) {
      P.fear += 0.3 + (P.hp - p.health) / 60;
      P.hp = p.health;
      if (p.health < 30) P.fear = Math.max(P.fear, P.need);
      g.speech.say(p, pick(HURT), { force: true, cd: 1 });
    }
    // The guard put down.
    for (let i = P.guards.length - 1; i >= 0; i--) {
      const q = P.guards[i];
      if (q.dead || q.removed || q.health <= 20 || q.rag || q.getup) { P.fear += 0.3; P.guards.splice(i, 1); }
    }
    // What he says, as the fear climbs.
    const k = P.fear / P.need;
    if ((P.lineT -= dt) <= 0) {
      const stage = k < 0.45 ? 0 : 1;
      if (stage !== P.stage || P.time > 12 * (P.stage + 1)) {
        P.stage = stage;
        P.lineT = 5;
        g.speech.say(p, pick(stage ? WAVER : NO), { force: true });
      } else P.lineT = 1;
    }
    g.hud.progress(`Intimidation : ${P.name}`, k);
    if (k >= 1) { this.give(); return; }
    if (d > 7.5 || P.time > PITCH_T) this.refuse(false);
  }

  give() {
    const g = this.game, P = this.P, p = P.n.ped, pl = g.player;
    g.hud.progress(null);
    p.state = 'post';
    g.speech.say(p, pick(YES), { force: true });
    P.paying = 2.4;
    this.after(0.9, () => { if (this.P === P && !pl.dead) g.speech.say(pl, `${formatMoney(P.t.rate)} par jour. Je passerai prendre l’enveloppe.`, { force: true }); });
    P.n.giveT = 2.4;
  }

  accept() {
    const g = this.game, P = this.P, shop = P.shop, I = g.interiors;
    const rec = { k: P.k, label: this.label(shop), x: shop.door.x, z: shop.door.z, nx: shop.door.nx, nz: shop.door.nz, rate: P.t.rate, due: 0, at: this.hours(), name: P.name };
    this.recs.set(rec.k, rec);
    delete this.lost[rec.k];
    P.n.racket = true;
    P.n.grace = this.game.time + 6; // (the gun still on him a moment: not a hold-up)
    this.endPitch();
    // « C'est rien, c'est rien » : the guard stands down, nobody calls.
    for (const m of I.npcs) if (m.role === 'guard' && !m.ped.dead && m.state === 'hostile') m.state = 'post';
    if (I.witnessT > 0) I.witnessT = -1;
    g.addMoney(rec.rate);
    g.stats.racket = this.recs.size;
    g.stats.racketCash = (g.stats.racketCash || 0) + rec.rate;
    g.hud.big('SOUS PROTECTION', `${rec.label} : ${formatMoney(rec.rate)} par jour`, 3.5);
    g.hud.toast(`Première enveloppe : ${formatMoney(rec.rate)}. Repassez chaque jour, l’argent vous attend sous la caisse (${DAYS_KEPT} jours au plus).`);
    if (P.t.baron && !this.V) this.after(3, () => { if (I.current === shop && !P.n.ped.dead) g.speech.say(P.n.ped, `${this.rival(true)} ne va pas aimer ça…`, { force: true }); });
    // (customers ran out: one of them calls)
    if (P.seen) this.call = { t: rnd.range(12, 20), x: shop.door.x, z: shop.door.z, lvl: 1 };
    if (g.missions.index >= 1 && !this.told) this.told = true;
    g.persist();
  }

  refuse(gone) {
    const g = this.game, P = this.P, p = P.n.ped;
    g.hud.progress(null);
    const scared = P.fear / P.need > 0.7;
    if (!gone && !p.dead) g.speech.say(p, scared ? 'Partez… partez, s’il vous plaît.' : pick(OUT), { force: true });
    this.endPitch();
    if (!p.dead && (!scared || P.seen)) this.call = { t: gone ? rnd.range(6, 10) : 5, x: P.shop.door.x, z: P.shop.door.z, lvl: 1 };
    if (!gone) g.hud.toast('Pas assez de peur : il refuse. Revenez plus convaincant.');
  }

  endPitch() {
    const P = this.P;
    if (!P) return;
    const n = P.n;
    n.pitch = null;
    if (n.think === pitchThink) n.think = null;
    if (n.state === 'racket') { n.state = 'post'; if (n.ped.state === 'racket') n.ped.state = 'post'; }
    this.game.hud.progress(null);
    this.P = null;
  }

  collect(shop, rec, n) {
    const g = this.game, pl = g.player, sum = Math.floor(rec.due);
    pl.heading = Math.atan2(n.ped.x - pl.x, n.ped.z - pl.z);
    rec.due -= sum;
    n.giveT = 1.6;
    if (!n.think) { n.think = pitchThink; n.state = 'racket'; this.after(1.7, () => { if (n.think === pitchThink && !n.pitch) { n.think = null; n.state = 'post'; } }); }
    g.speech.say(n.ped, pick(PAY), { force: true });
    g.addMoney(sum);
    g.stats.racketCash = (g.stats.racketCash || 0) + sum;
    g.hud.toast(`Enveloppe de ${rec.name} : ${formatMoney(sum)}.`);
    g.persist();
  }

  // ---- Outdoors (game.update) ------------------------------------------------------------
  ready() {
    const g = this.game, pl = g.player;
    return !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !(g.arrest && g.arrest.A) && !(g.bounty && g.bounty.job && g.bounty.job.st !== 'offer') && !(g.deals && g.deals.job && g.deals.job.st !== 'offer');
  }

  update(dt) {
    const g = this.game;
    if (this.later.length) {
      const due = this.later.filter((l) => l.at <= g.time);
      if (due.length) { this.later = this.later.filter((l) => l.at > g.time); for (const l of due) l.fn(); }
    }
    const c = this.call;
    if (c && (c.t -= dt) <= 0) {
      this.call = null;
      if (g.police.wanted < c.lvl && !g.player.dead) { g.police.setWanted(c.lvl, c.x, c.z); g.hud.toast('Un commerçant a porté plainte : la police vous cherche.'); }
    }
    if (this.V) { this.updateRivals(dt); return; }
    if (!this.told) {
      if (g.missions.index < 1 || !this.ready()) return;
      if ((this.tellT -= dt) > 0) return;
      this.told = true;
      g.phone.text('Lulu', `Les boutiques de la Presqu’île paient ${this.rival()} pour garder leur vitrine entière. Va leur expliquer qu’ils ont un nouveau protecteur. Le patron, derrière sa caisse : tu lui fais ta proposition (Y), tu lui fais peur s’il le faut, et tu repasses chaque jour prendre l’enveloppe. Les chaînes, oublie : leurs gérants n’ont pas la main sur la caisse.`);
      return;
    }
    if (this.recs.size < 2 || !this.ready()) return;
    if ((this.visitT -= dt) > 0) return;
    this.startVisit();
  }

  // ---- The rivals ------------------------------------------------------------------------
  startVisit() {
    const g = this.game, pl = g.player;
    // (a shop open at this hour: nobody holds up a lowered shutter)
    const shops = g.interiors.shops;
    const open = (r) => { const s = shops.find((q) => q.door && this.key(q) === r.k); return !!s && (!(s.clothes || s.jewel) || g.interiors.bankOpen(s)); };
    const cands = [...this.recs.values()].filter((r) => { const d = dist(r.x, r.z, pl.x, pl.z); return d > 120 && d < 900 && open(r); });
    if (!cands.length) { this.visitT = 120; return; }
    const r = cands[Math.floor(rnd() * cands.length)];
    this.V = { k: r.k, rec: r, T: 240, men: [{ down: false }, { down: false }] };
    g.phone.text(r.name, `C’est ${r.name}, ${r.label}. Deux hommes ${this.rival() === 'le Baron' ? 'du Baron' : 'de la Guillotière'} sont dans la boutique, armés. Ils disent que maintenant c’est eux qu’on paie. Ils reviennent prendre la caisse dans un quart d’heure. Faites quelque chose !`, { label: `Itinéraire vers ${r.label}`, act: () => g.phone.route({ x: r.x, z: r.z }, r.label) });
    g.hud.toast(`SMS de ${r.name} : les hommes ${this.rival() === 'le Baron' ? 'du Baron' : 'd’en face'} veulent sa boutique. Allez-y (${Math.round(dist(r.x, r.z, pl.x, pl.z))} m).`);
  }

  updateRivals(dt) {
    const g = this.game, V = this.V;
    const inside = g.interiors.current && this.key(g.interiors.current) === V.k;
    if (inside) return;
    if ((V.T -= dt) > 0) return;
    this.V = null;
    this.visitT = rnd.range(600, 1000);
    if (!this.recs.has(V.k)) return;
    this.recs.delete(V.k);
    this.lost[V.k] = 'rival';
    g.stats.racket = this.recs.size;
    g.phone.text(V.rec.name, `Vous n’êtes pas venu. Ils ont pris la caisse. Maintenant je paie ${this.rival()}, je n’ai pas le choix. Ne revenez pas.`);
    g.persist();
  }

  spawnThugs(shop) {
    const g = this.game, I = g.interiors, B = shop.B, V = this.V;
    const till = B.tills[0];
    if (!till) return;
    const own = this.owner(I);
    if (own) { own.state = 'cower'; own.ped.state = 'post'; }
    let i = 0;
    for (const m of V.men) {
      if (m.down) continue;
      const sx = (i === 0 ? -1.1 : 1.0);
      let x = B.ox + till.x + sx, z = B.oz + till.z - (i === 0 ? 0.9 : 2.4);
      if (B.grid.blocked(x, z)) { x = B.ox + till.x; z = B.oz + till.z - 1.6; }
      const p = new Ped(g, x, z, { persistent: true, outfit: { skin: i ? 0xc8946c : 0xe0b090, hair: 0x1a1410, top: i ? 0x1b1d22 : 0x3a3328, bottom: 0x22262e, shoes: 0x111111, hat: null, legs: 'pants', sleeves: 'long', hood: true } });
      p.managed = true;
      p.heading = 0;
      p.health = p.maxHealth = 90;
      p.speaker = i === 0 ? 'Le grand' : 'Le second';
      p.h.gun.visible = false;
      g.peds.list.push(p);
      I.npcs.push({ ped: p, role: 'thug', thug: true, state: 'thug', think: thugThink, home: { x, z, heading: 0 }, timer: 0, calmT: 1.4 + i * 0.4, shootCd: 0.8 + i * 0.5, shots0: g.stats.shots || 0, lead: i === 0, lean: i === 0, man: m });
      i++;
    }
    if (i && !V.told) { V.told = true; g.hud.toast('Deux hommes armés au comptoir. Ils ne vous ont pas encore vu…'); }
  }

  updateVisit(shop) {
    const g = this.game, I = g.interiors, V = this.V;
    let left = 0;
    for (const n of I.npcs) {
      if (!n.thug) continue;
      const p = n.ped;
      if (!n.man.down && (p.dead || p.removed || p.health <= 0)) n.man.down = true;
      if (!n.man.down) left++;
    }
    if (left || V.men.some((m) => !m.down)) return;
    // Both down: the shop is his for good, the day's envelope doubled.
    const rec = this.recs.get(V.k);
    this.V = null;
    this.visitT = rnd.range(600, 1000);
    if (!rec) return;
    this.accrue(rec);
    rec.due = Math.min(rec.rate * (DAYS_KEPT + 1), rec.due + rec.rate);
    g.stats.racketDefended = (g.stats.racketDefended || 0) + 1;
    g.hud.big('BOUTIQUE DÉFENDUE', `${rec.label} reste sous votre protection`, 3);
    const own = this.owner(I);
    if (own && !own.ped.dead) {
      own.state = 'post'; own.racket = true;
      this.after(1.5, () => { if (I.current === shop && !own.ped.dead) g.speech.say(own.ped, 'Merci… Merci. Je vous ai mis un petit supplément.', { force: true }); });
    }
    g.persist();
  }

  // ---- Phone and map ---------------------------------------------------------------------
  // Lulu's line: the round of the envelopes (the nearest full one first).
  round() {
    const g = this.game, pl = g.player;
    let best = null, bd = Infinity;
    for (const r of this.recs.values()) {
      this.accrue(r);
      const d = dist(r.x, r.z, pl.x, pl.z) - (r.due >= r.rate * 0.5 ? 2000 : 0);
      if (d < bd) { bd = d; best = r; }
    }
    if (best) g.phone.route({ x: best.x, z: best.z }, `${best.label} (${formatMoney(Math.floor(best.due))})`);
  }

  drawMinimap(dot, flash) {
    const pl = this.game.player;
    for (const r of this.recs.values()) {
      if (Math.abs(r.x - pl.x) > 400 || Math.abs(r.z - pl.z) > 400) continue;
      if (this.V && this.V.k === r.k) dot(r.x, r.z, 5, flash ? '#ff3030' : '#ffffff', '#000');
      else dot(r.x, r.z, 3.2, r.due >= r.rate * 0.5 ? '#3ddc84' : '#1f7a4a', '#000');
    }
  }
}
