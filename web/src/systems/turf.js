// The war of the quarters: gang turf, as in GTA's gang wars. Six squares of
// the city are held by a crew: round the Guillotière (place Gabriel Péri,
// place Raspail, place Antonin Jutard) the Guillotière gang, red caps,
// hoods up; on this side of the rivers (place Sathonay, place Saint-Paul,
// place Carnot) the Baron's men, tweed caps and green coats. Their men
// hang about the square, smoking, on the phone, and they do not like
// strangers: too long under their nose and they warn him off, twice.
//
// Start something there (a gun pointed at one of them, a shot, a blow, or
// a third warning ignored) and it is war: the men on the square first, then
// their friends, on foot and by car, three waves. Stay and put them all
// down and the square is his: his own crew (mustard beanies, one of Lulu's
// boys at their head) holds it, and its takings pile up by the game day, kept for him
// up to three days (Y by their head man). Leave the square while it lasts, or fall,
// and the war is lost.
//
// A square he holds is not left in peace: now and then its old owners come
// back for it. His man there texts, and he has two and a half minutes to get there;
// his men fight with him. Too late: the square is theirs again.
//
// Ped fields: p.turf = { s (spot), k ('G' | 'B' | 'P'), lead, st, ... },
// p.turfMate (one of his: weapons.npcShoot keeps their fire off him).

import { Ped } from './peds.js';
import { Driver } from './traffic.js';
import { Vehicle } from '../entities/vehicle.js';
import { gearGroup } from '../entities/clothes.js';
import { CFG as AVATARS } from '../entities/avatar.js';
import { MISSIONS, BARON_GREEN } from './missions.js';
import { T } from '../world/grid.js';
import { makeRng, dist, dampAngle, clamp, formatMoney, wrapAngle } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x7e44f0);

// The squares, at their street plates' centre (world/streetPlates.json).
const SPOTS = [
  { id: 'peri', name: 'place Gabriel Péri', x: 588.3, z: 848.8, k: 'G', rate: 300, lead: 'Kader' },
  { id: 'raspail', name: 'place Raspail', x: 396.4, z: 816.1, k: 'G', rate: 220, lead: 'Fred' },
  { id: 'jutard', name: 'place Antonin Jutard', x: 429.5, z: 671.8, k: 'G', rate: 200, lead: 'Tonio' },
  { id: 'sathonay', name: 'place Sathonay', x: -430.0, z: -708.6, k: 'B', rate: 240, lead: 'Bébert' },
  { id: 'saintpaul', name: 'place Saint-Paul', x: -644.4, z: -393.5, k: 'B', rate: 220, lead: 'Yanis' },
  { id: 'carnot', name: 'place Carnot', x: -566.5, z: 1270.9, k: 'B', rate: 280, lead: 'Gégé' },
];
const SKINS = [0xe0ac87, 0xc88664, 0x8d5a3b, 0xf1c9a5, 0x6b4430, 0xd8a080];
const GANGS = {
  G: {
    name: 'la bande de la Guillotière', short: 'la Guillotière', color: '#e53935', paint: 0x16171a, hat: 'casquette-rouge',
    // (the bodies: red jumpers and black tees; the lighter wardrobe keeps the small set)
    av: ['Male_Adult_06', 'Male_Adult_09', 'Male_Adult_06', 'Male_Adult_09'], small: ['Male_Adult_06', 'Male_Adult_09'],
    outfit: { hair: 0x111111, top: 0x1d1d22, bottom: 0x22252b, shoes: 0xe8e8e8, hat: null, hood: true, hairStyle: 'buzz', sleeves: 'long', legs: 'pants', jacket: 0x6e1616 },
  },
  B: {
    name: 'les hommes du Baron', short: 'le Baron', color: '#43a047', paint: 0x14241a, hat: 'gapette',
    av: ['Business_Male_02', 'Male_Adult_11', 'Business_Male_02', 'Male_Adult_11'], small: ['Male_Adult_11', 'Male_Adult_09'],
    outfit: { hair: 0x2a1c14, top: 0x1a1a1a, bottom: 0x1a1a1a, shoes: 0x111111, hat: null, hairStyle: 'short', sleeves: 'long', legs: 'pants', jacket: BARON_GREEN },
  },
  P: {
    name: 'tes gars', short: 'toi', color: '#e0559a', hat: 'bonnet-moutarde',
    // (Lulu's boys: the pink hoodie, hood up, goes without the beanie)
    av: ['Male_Adult_18', 'Male_Adult_16', 'Male_Adult_01'], small: ['Male_Adult_01', 'Male_Adult_11'],
    outfit: { hair: 0x2a1c14, top: 0x5a2a40, bottom: 0x2a2d33, shoes: 0x222222, hat: null, hairStyle: 'short', sleeves: 'long', legs: 'pants', jacket: 0x2b2b30 },
  },
};
// (how they shoot it out with him: tactics.js)
const FIGHT_HOW = { acc: 0.15, rate: [0.6, 1.3], range: 28 }, FIGHT_SMG = { acc: 0.15, rate: [0.2, 0.5], range: 28 };
const SPAWN_R = 130; // (the men are on their square within this of him)
const DROP_R = 175; // (and gone past this)
const WAR_R = 120; // (further from the square, the war is given up)
const DAYS_KEPT = 3;
const ATTACK_T = 150; // (to get to a square under attack)

const WARN = [
  ['T’es pas chez toi, ici. Tu circules.', 'Eh, toi. Ici c’est chez nous. Va voir ailleurs.', 'Tu cherches quelque chose ? Non ? Alors dégage.'],
  ['Je vais pas te le dire trois fois.', 'Dernier avertissement, mon grand.', 'Tu veux des problèmes, c’est ça ?'],
];
const FIGHT = ['Il veut la guerre, il va l’avoir !', 'Sortez les feux !', 'On le fume, allez !', 'T’aurais pas dû venir ici !'];
const CREW_HI = ['Salut patron.', 'Tranquille, patron. Rien à signaler.', 'Ça tourne bien, sur la place.', 'Patron ! On tient le coin.'];
const CREW_PAY = ['Tiens, la recette. Tout y est.', 'Voilà ta part, patron.', 'La semaine a été bonne.'];

function pick(a) { return a[Math.floor(rnd() * a.length)]; }

// The men's brain: what each one does, by side and state (Turf.think).
function turfBrain(p, dt) {
  const W = p.game.turf;
  if (!W || !p.turf) { p.brain = null; return; }
  W.think(p, dt);
}
// (downed.js, loot.js and Jo: an enemy with his gun out is a gunman)
turfBrain.armed = (p) => !!(p.turf && p.turf.k !== 'P' && p.alerted);

function walk(p, x, z, dt, sp) {
  const d = dist(p.x, p.z, x, z);
  if (d < 0.5) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = sp; p.anim = sp > 3 ? 'run' : 'walk';
  const want = Math.atan2(x - p.x, z - p.z);
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

export class Turf {
  constructor(game) {
    this.game = game;
    this.spots = SPOTS.map((s) => ({ ...s, cx: s.x, cz: s.z, pts: null }));
    this.own = {}; // id → 'G' | 'B' | 'P' (who holds it, when not its first owner)
    this.due = {}; this.at = {};
    this.told = false; this.tellT = 300;
    this.won = 0;
    this.crews = new Map(); // id → the men on the square now
    this.war = null;
    this.attack = null; // { s, k, T } a square of his under attack, him away
    this.attackT = 700;
    this.later = [];
    this.warnT = 0;
  }

  after(t, fn) { this.later.push({ at: this.game.time + t, fn }); }

  owner(s) { return this.own[s.id] || s.k; }
  gangName(k, cap) {
    let n = GANGS[k].name;
    if (k === 'B' && this.game.missions.index >= MISSIONS.length) n = 'les orphelins du Baron';
    return cap ? n[0].toUpperCase() + n.slice(1) : n;
  }
  get held() { return this.spots.filter((s) => this.owner(s) === 'P'); }

  // ---- Save ----------------------------------------------------------------------------
  store() {
    const due = {};
    for (const s of this.held) { this.accrue(s); due[s.id] = Math.floor(this.due[s.id] || 0); }
    return { own: { ...this.own }, due, told: this.told, won: this.won };
  }

  load(d) {
    this.clearAll();
    this.own = {}; this.due = {}; this.at = {};
    this.told = false; this.tellT = 300; this.won = 0; this.attack = null; this.attackT = 600 + rnd() * 400; this.later = [];
    if (!d) return;
    for (const s of this.spots) if (d.own && (d.own[s.id] === 'P' || d.own[s.id] === 'G' || d.own[s.id] === 'B')) this.own[s.id] = d.own[s.id];
    for (const s of this.held) { this.due[s.id] = clamp(+(d.due && d.due[s.id]) || 0, 0, s.rate * DAYS_KEPT); }
    this.told = !!d.told;
    this.won = d.won || 0;
  }

  // Death, arrest: a war under way is lost; the men go home.
  reset() {
    if (this.war) this.endWar(false, this.war.attack ? 'Vous êtes tombé : la place est perdue.' : null);
    this.clearAll();
  }

  clearAll() {
    for (const [, list] of this.crews) for (const p of list) this.release(p, true);
    this.crews.clear();
    if (this.war) { for (const p of this.war.men) this.release(p, true); for (const c of this.war.cars) this.dropCar(c); }
    this.war = null;
  }

  hours() {
    const s = this.game.sky;
    return Math.floor(s.date.getTime() / 86400000) * 24 + s.time;
  }

  accrue(s) {
    const now = this.hours();
    if (this.at[s.id] === undefined) this.at[s.id] = now;
    if (now > this.at[s.id]) this.due[s.id] = Math.min(s.rate * DAYS_KEPT, (this.due[s.id] || 0) + (s.rate * (now - this.at[s.id])) / 24);
    this.at[s.id] = now;
  }

  get pending() {
    let n = 0;
    for (const s of this.held) { this.accrue(s); n += Math.floor(this.due[s.id] || 0); }
    return n;
  }

  ready() {
    const g = this.game, pl = g.player;
    return !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !(g.arrest && g.arrest.A) &&
      !(g.bounty && g.bounty.job && g.bounty.job.st !== 'offer') && !(g.deals && g.deals.job && g.deals.job.st !== 'offer') && !(g.fabrique && g.fabrique.raid);
  }

  // The square's own ground: its centre on the walkable streets, and the
  // spots where the men stand about.
  place(s) {
    if (s.pts) return;
    const grid = this.game.grid;
    const L = grid.landing(s.x, s.z, 40) || { x: s.x, z: s.z };
    s.cx = L.x; s.cz = L.z;
    s.pts = [];
    for (let k = 0; k < 60 && s.pts.length < 6; k++) {
      const a = rnd() * Math.PI * 2, r = rnd.range(2.5, 8);
      const q = grid.landing(s.cx + Math.sin(a) * r, s.cz + Math.cos(a) * r, 5);
      if (!q || !grid.reachable(q.x, q.z) || grid.type(q.x, q.z) === T.ROAD) continue;
      if (s.pts.some((o) => dist(o.x, o.z, q.x, q.z) < 2.2)) continue;
      if (!grid.clearPath(s.cx, s.cz, q.x, q.z, 0.3)) continue;
      s.pts.push({ x: q.x, z: q.z });
    }
    if (!s.pts.length) s.pts.push({ x: s.cx, z: s.cz });
  }

  seen(x, z) {
    const g = this.game, c = g.camera.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    if (d < 5) return true;
    if (d > 160) return false;
    const fx = -Math.sin(g.cam.yaw), fz = -Math.cos(g.cam.yaw);
    if (dx * fx + dz * fz < 0.5 * d) return false;
    return g.grid.lineOfSight(c.x, c.z, x, z);
  }

  // ---- The game's tick ------------------------------------------------------------------
  update(dt) {
    const g = this.game;
    if (this.later.length) {
      const due = this.later.filter((l) => l.at <= g.time);
      if (due.length) { this.later = this.later.filter((l) => l.at > g.time); for (const l of due) l.fn(); }
    }
    if (!this.told) {
      if (g.missions.index < 1 || !this.ready()) return;
      if ((this.tellT -= dt) > 0) return;
      this.tell();
      return;
    }
    const pl = g.player;
    if (this.war) this.updateWar(dt);
    else if (this.attack) this.updateAttack(dt);
    else if (this.held.length) this.scheduleAttack(dt);
    // (the men on the squares near him, twice a second)
    if ((this.scanT = (this.scanT || 0) - dt) > 0) return;
    this.scanT = 0.5;
    const out = g.interior || g.missions.active || pl.dead;
    for (const s of this.spots) {
      const d = dist(pl.x, pl.z, s.x, s.z);
      const list = this.crews.get(s.id);
      if (list) {
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i];
          if (p.removed || p.dead) { list.splice(i, 1); continue; }
          if ((!p.turf || p.turf.k !== this.owner(s)) && !(this.war && this.war.s === s)) { this.release(p, true); list.splice(i, 1); }
        }
        if ((d > DROP_R || out) && !(this.war && this.war.s === s)) {
          for (const p of list) this.release(p, true);
          this.crews.delete(s.id);
        }
        continue;
      }
      if (out || d > SPAWN_R || (pl.vehicle && pl.vehicle.isHeli && (pl.vehicle.y || 0) > 30)) continue;
      if (this.war && this.war.s === s) continue;
      this.place(s);
      // (not popping up before his eyes)
      if (this.seen(s.cx, s.cz) && d < 70) continue;
      this.crews.set(s.id, this.spawnCrew(s, this.owner(s)));
    }
  }

  tell() {
    const g = this.game;
    this.told = true;
    const s = this.spots.find((o) => o.id === 'raspail');
    g.phone.text('Lulu', 'Tu veux que les choses sérieuses commencent ? Les places, mon grand. La Guillotière tient trois coins de l’autre côté du Rhône, les hommes du Baron trois autres. Chaque place, c’est du deal, des enveloppes, du respect. Prends-leur. Commence par la place Raspail, juste après le pont. Et viens pas tout seul.',
      { label: 'Itinéraire vers la place Raspail', act: () => g.phone.route({ x: s.cx, z: s.cz }, 'Place Raspail') });
  }

  // Lulu's line.
  phoneRow(phone) {
    const g = this.game, pl = g.player;
    if (!this.told) return;
    const mine = this.held.length, due = this.pending;
    let best = null, bd = Infinity;
    for (const s of this.spots) {
      if (this.owner(s) === 'P') continue;
      const d = dist(pl.x, pl.z, s.x, s.z);
      if (d < bd) { bd = d; best = s; }
    }
    phone.row('La guerre des places', `${mine}/${this.spots.length} places tenues${due ? ` · ${formatMoney(due)} de recette` : ''}${best ? ` · la plus proche : ${best.name}` : ''}`, '⚑', () => {
      phone.close();
      if (this.attack) { const s = this.attack.s; this.place(s); phone.route({ x: s.cx, z: s.cz }, s.name[0].toUpperCase() + s.name.slice(1)); return; }
      // (the takings first, if there are; else the next square to take)
      let to = best;
      if (due) { let bdd = Infinity; for (const s of this.held) { const dd = dist(pl.x, pl.z, s.x, s.z); if ((this.due[s.id] || 0) >= 1 && dd < bdd) { bdd = dd; to = s; } } }
      if (!to) { g.hud.toast('Lulu : « Toutes les places sont à toi. Tiens-les. »'); return; }
      this.place(to);
      phone.route({ x: to.cx, z: to.cz }, to.name[0].toUpperCase() + to.name.slice(1));
    });
  }

  // ---- The men ---------------------------------------------------------------------------
  make(x, z, k, s) {
    const g = this.game, G = GANGS[k];
    const list = AVATARS.small ? G.small : G.av, av = list[(this.made = (this.made || 0) + 1) % list.length];
    const outfit = { skin: pick(SKINS), ...G.outfit, avatar: av };
    const p = new Ped(g, x, z, { persistent: true, outfit });
    if (av !== 'Male_Adult_18') p.h.setGear(gearGroup({ hat: G.hat }));
    p.brain = turfBrain; p.anim = 'idle';
    p.health = p.maxHealth = k === 'P' ? 110 : 90;
    p.turf = { s, k, st: 'loiter', pi: 0, waitT: rnd.range(2, 8), wait: pick(['smoke', 'phone', 'idle', 'idle']), warn: 0, warnT: 0, shot: g.weapons.lastShotT ?? -99 };
    if (k === 'P') p.turfMate = true;
    p.pockets = { cash: rnd.int(30, 180), wpn: 'pistol', rounds: rnd.int(6, 14), armor: 0, stock: k === 'P' ? 0 : rnd.int(0, 3), tickets: 0, heal: 0, knife: false, things: k === 'P' ? [] : ['des sachets', 'un téléphone à clapet'] };
    g.peds.list.push(p);
    return p;
  }

  spawnCrew(s, k) {
    const list = [], n = k === 'P' ? 3 : 4;
    for (let i = 0; i < n; i++) {
      const q = s.pts[i % s.pts.length];
      const p = this.make(q.x + rnd.range(-0.6, 0.6), q.z + rnd.range(-0.6, 0.6), k, s);
      p.turf.pi = i % s.pts.length;
      p.heading = rnd() * Math.PI * 2;
      if (i === 0) { p.turf.lead = true; if (k === 'P') p.speaker = s.lead; }
      list.push(p);
    }
    return list;
  }

  // His men, in from out of sight, to their places on the square.
  arriveCrew(s) {
    const grid = this.game.grid;
    let from = null;
    for (let k = 0; k < 40 && !from; k++) {
      const a = rnd() * Math.PI * 2, r = rnd.range(30, 55);
      const q = grid.landing(s.cx + Math.sin(a) * r, s.cz + Math.cos(a) * r, 6);
      if (q && grid.reachable(q.x, q.z) && (k > 30 || !this.seen(q.x, q.z))) from = q;
    }
    if (!from) return this.spawnCrew(s, 'P');
    const list = [];
    for (let i = 0; i < 3; i++) {
      const q = grid.landing(from.x + rnd.range(-1.5, 1.5), from.z + rnd.range(-1.5, 1.5), 4) || from;
      const p = this.make(q.x, q.z, 'P', s);
      p.turf.pi = i % s.pts.length; p.turf.hurry = true;
      if (i === 0) { p.turf.lead = true; p.speaker = s.lead; }
      list.push(p);
    }
    return list;
  }

  release(p, remove) {
    if (!p || p.removed) return;
    if (p.dead) { p.brain = null; p.turf = null; return; }
    if (p.inVehicle) { p.brain = null; p.turf = null; p.persistent = false; return; }
    p.brain = null; p.turf = null; p.turfMate = false; p.alerted = false; p.speaker = null;
    if (remove && !this.seen(p.x, p.z) && !p.downed) { p.remove(); return; }
    p.persistent = false;
    if (p.h.gun.visible) p.h.gun.visible = false;
    if (!p.downed) { p.state = 'flee'; p.timer = 10; p.threat = { x: this.game.player.x, z: this.game.player.z }; }
  }

  arm(p, gun = 'pistol') {
    if ((p.h.gun.visible && p.gunSound) || p.disarmT > 0) return;
    p.h.setGun(gun); p.h.gun.visible = true; p.gunSound = gun;
    p.shootCd = rnd.range(0.5, 1.2);
  }

  // Who someone on the square fights: for the gang, him (or Jo) and his
  // men; for his men, the gang's.
  foe(p, range) {
    const g = this.game, pl = g.player, k = p.turf.k;
    let best = null, bd = range;
    const take = (o) => {
      const d = dist(p.x, p.z, o.x, o.z);
      if (d < bd && g.grid.lineOfSight(p.x, p.z, o.x, o.z)) { bd = d; best = o; }
    };
    const war = this.war;
    if (k === 'P') {
      if (war) for (const o of war.men) if (!o.dead && !o.removed && !o.downed && !o.inVehicle && o.alerted) take(o);
      return best;
    }
    if (!pl.dead && !g.interior) take(pl);
    if (war) { const mine = this.crews.get(war.s.id); if (mine) for (const o of mine) if (o.turf && o.turf.k === 'P' && !o.dead && !o.downed) take(o); }
    return best;
  }

  think(p, dt) {
    const g = this.game, pl = g.player, T0 = p.turf, s = T0.s;
    const d = dist(p.x, p.z, pl.x, pl.z), face = Math.atan2(pl.x - p.x, pl.z - p.z);
    const hurt = p.hurtBy; p.hurtBy = null;
    const aimed = p.state === 'hands';
    if (aimed) p.state = 'wander';
    if (T0.k === 'P') { this.thinkMate(p, dt, d, face, hurt); return; }
    switch (T0.st) {
      case 'loiter': {
        this.loiter(p, dt);
        // (shots near, a gun on them, a blow, the war already on)
        const shot = g.weapons.lastShotT > T0.shot && d < 45 && !(this.war && this.war.s !== s);
        T0.shot = g.weapons.lastShotT ?? -99;
        const pointed = !pl.vehicle && pl.weapon !== 'fists' && g.input.aiming() && d < 30 &&
          (aimed || Math.abs(wrapAngle(Math.atan2(p.x - pl.x, p.z - pl.z) - pl.heading)) < 0.22);
        const rammed = pl.vehicle && d < 4 && pl.vehicle.speed > 5;
        if (hurt === 'player' || hurt === 'ally' || pointed || shot || rammed) { this.provoke(s, p, pointed ? 'aim' : 'hit'); return; }
        if (hurt === 'npc') { this.provoke(s, p, 'hit'); return; }
        // Too long under their nose: two warnings, then the guns.
        if (T0.lead && !pl.vehicle && !pl.dead && d < 8 && !g.interior) {
          T0.warnT += dt * (d < 4 ? 1.6 : 1);
          p.heading = dampAngle(p.heading, face, 4, dt); p.speed = 0; p.anim = 'idle';
          if (T0.warnT > 3.5 + T0.warn * 5) {
            if (T0.warn >= 2) { this.provoke(s, p, 'stay'); return; }
            g.speech.say(p, pick(WARN[T0.warn]), { force: true });
            if (T0.warn === 0 && !g.stats.turfWarnTold) { g.stats.turfWarnTold = 1; this.after(2.4, () => g.hud.toast(`${this.gangName(T0.k, true)} tient ${s.name}. Restez, et c’est la guerre.`)); }
            T0.warn++;
          }
        } else T0.warnT = Math.max(0, T0.warnT - dt * 0.5);
        return;
      }
      case 'run': {
        // (reinforcements: to the square, guns out)
        const f = this.foe(p, 30);
        if (f) { T0.st = 'fight'; return; }
        if (walk(p, s.cx, s.cz, dt, 4.6) || dist(p.x, p.z, s.cx, s.cz) < 8) T0.st = 'fight';
        return;
      }
      case 'fight': this.gunfight(p, dt); return;
    }
  }

  loiter(p, dt) {
    const T0 = p.turf, s = T0.s, q = s.pts[T0.pi % s.pts.length];
    if (dist(p.x, p.z, q.x, q.z) > 0.7) walk(p, q.x, q.z, dt, T0.hurry ? 1.9 : 1.2);
    else {
      T0.hurry = false;
      p.speed = 0; p.anim = T0.wait;
      // (facing into the square, more or less)
      p.heading = dampAngle(p.heading, Math.atan2(s.cx - p.x, s.cz - p.z) + (p.id % 3 - 1) * 0.9, 1.5, dt);
      if ((T0.waitT -= dt) <= 0) { T0.waitT = rnd.range(6, 14); if (rnd() < 0.4) T0.pi = (T0.pi + 1 + rnd.int(0, 2)) % s.pts.length; T0.wait = pick(['smoke', 'phone', 'idle', 'idle']); }
    }
  }

  gunfight(p, dt) {
    const g = this.game, f = this.foe(p, 55);
    this.arm(p, p.turf.gun || 'pistol');
    if (!f) {
      // (no one in sight: to the square, or to him)
      const pl = g.player, d = dist(p.x, p.z, pl.x, pl.z);
      p.cover = null; p.crouch = false;
      if (d < WAR_R && !pl.dead) g.tactics.fight(p, dt, FIGHT_HOW);
      else walk(p, p.turf.s.cx, p.turf.s.cz, dt, 2.4);
      return;
    }
    if (f === g.player) { g.tactics.fight(p, dt, p.gunSound === 'smg' ? FIGHT_SMG : FIGHT_HOW); return; }
    const d = dist(p.x, p.z, f.x, f.z), face = Math.atan2(f.x - p.x, f.z - p.z);
    if (d > 28) { p.cover = null; p.crouch = false; g.tactics.travel(p, f.x, f.z, dt, 4.4); }
    else {
      const cs = d < 6 ? null : g.cover.aiUpdate(p, dt, f.x, f.z);
      if (cs === 'move' || cs === 'duck') return;
      p.speed = 0; p.anim = 'aim';
      p.heading = dampAngle(p.heading, face, 10, dt);
      if (!cs && p.suppT > 0.7) { p.anim = 'cover'; p.shootCd = Math.max(p.shootCd || 0, 0.3); }
    }
    if (d < 42) {
      p.shootCd = (p.shootCd ?? 0.6) - dt;
      if (p.shootCd <= 0) {
        p.shootCd = p.gunSound === 'smg' ? rnd.range(0.2, 0.5) : rnd.range(0.6, 1.3);
        p.heading = face;
        g.weapons.npcShoot(p, f, 0.195 * clamp(1.35 - d / 40, 0.3, 1.1));
      }
    }
  }

  // His men: standing about, a word for him, the takings; in a war, guns.
  thinkMate(p, dt, d, face, hurt) {
    const g = this.game, pl = g.player, T0 = p.turf, s = T0.s;
    if (hurt === 'player' && !this.war) {
      T0.hits = (T0.hits || 0) + 1;
      g.speech.say(p, T0.hits > 1 ? 'Patron, t’es malade ou quoi ?!' : 'Eh ! Doucement, patron !', { force: true });
    }
    if (this.war && this.war.s === s) {
      const f = this.foe(p, 50);
      if (f) {
        this.arm(p);
        const df = dist(p.x, p.z, f.x, f.z), ff = Math.atan2(f.x - p.x, f.z - p.z);
        const cs = df < 6 ? null : g.cover.aiUpdate(p, dt, f.x, f.z);
        if (cs === 'move' || cs === 'duck') return;
        p.speed = 0; p.anim = 'aim'; p.heading = dampAngle(p.heading, ff, 10, dt);
        p.shootCd = (p.shootCd ?? 0.8) - dt;
        if (p.shootCd <= 0 && df < 40) { p.shootCd = rnd.range(0.7, 1.4); p.heading = ff; g.weapons.npcShoot(p, f, 0.2 * clamp(1.35 - df / 40, 0.3, 1.1)); }
        return;
      }
      p.cover = null; p.crouch = false;
      if (dist(p.x, p.z, s.cx, s.cz) > 14) { walk(p, s.cx, s.cz, dt, 3.6); return; }
    } else if (p.h.gun.visible) p.h.gun.visible = false;
    this.loiter(p, dt);
    if (pl.vehicle || pl.dead || d > 6) { T0.hi = false; return; }
    if (!T0.hi && d < 4.5) { T0.hi = true; if (T0.lead || rnd() < 0.3) g.speech.say(p, pick(CREW_HI), { force: false }); }
    if (d < 4) p.heading = dampAngle(p.heading, face, 3, dt);
    if (T0.lead && d < 3.2 && !this.war) {
      this.accrue(s);
      const due = Math.floor(this.due[s.id] || 0);
      if (due >= 1) {
        const h = g.hud;
        const t = `Y : récupérer la recette de la place (${formatMoney(due)})`;
        if (h.helpSet && h.helpText) { if (!h.helpText.includes('Y :')) h.help(`${h.helpText} · ${t}`); } else h.help(t);
        if (g.input.hit('KeyY')) this.collect(s, p, due);
      }
    }
  }

  collect(s, p, sum) {
    const g = this.game, pl = g.player;
    pl.heading = Math.atan2(p.x - pl.x, p.z - pl.z);
    pl.gest = 'talk'; pl.gestT = 1.4;
    this.due[s.id] -= sum;
    g.speech.say(p, pick(CREW_PAY), { force: true });
    g.addMoney(sum);
    g.audio.cash();
    g.stats.turfCash = (g.stats.turfCash || 0) + sum;
    g.hud.toast(`Recette de ${s.name} : ${formatMoney(sum)}.`);
    g.persist();
  }

  // ---- The war ---------------------------------------------------------------------------
  provoke(s, p, why) {
    const g = this.game;
    if (this.war) { if (this.war.s === s) this.alert(this.war.men); return; }
    if (this.owner(s) === 'P') return;
    const list = this.crews.get(s.id) || [];
    const k = this.owner(s);
    this.war = { s, k, attack: false, wave: 1, waves: 3, men: list.slice(), cars: [], awayT: 0, gapT: 0, t: 0 };
    this.crews.delete(s.id);
    this.alert(this.war.men);
    if (p && !p.dead) g.speech.say(p, pick(FIGHT), { force: true });
    g.hud.toast(`Guerre pour ${s.name} contre ${this.gangName(k)} ! Tenez la place.`);
    g.audio.tone(220, 0.3, 0.06, 'sawtooth'); g.audio.tone(165, 0.4, 0.06, 'sawtooth', 0.25);
    g.stats.turfWars = (g.stats.turfWars || 0) + 1;
    if (g.hud.waypoint && dist(g.hud.waypoint.x, g.hud.waypoint.z, s.cx, s.cz) < 40) { g.hud.waypoint = null; g.hud.wpRoute = null; }
    if (why === 'aim' && g.partner && g.partner.active && g.partner.st === 'with' && !g.partner.p.inVehicle) g.speech.say(g.partner.p, 'Ça part en vrille ! Je te couvre !', { force: true });
  }

  alert(list) {
    let i = 0;
    for (const p of list) {
      if (p.dead || p.removed || !p.turf) continue;
      if (p.turf.st === 'loiter') p.turf.st = 'fight';
      p.alerted = true;
      p.turf.gun = i++ === 1 ? 'smg' : 'pistol';
      p.shootCd = rnd.range(0.5, 1.4);
    }
  }

  out(p) {
    if (p.dead || p.removed || p.downed || !p.turf) return true;
    if (p.inVehicle) return false;
    return p.state === 'flee' || dist(p.x, p.z, this.war.s.cx, this.war.s.cz) > WAR_R + 40;
  }

  updateWar(dt) {
    const g = this.game, W = this.war, s = W.s, pl = g.player;
    W.t += dt;
    const d = dist(pl.x, pl.z, s.cx, s.cz);
    // (cars on their way: get out by the square, or when stuck)
    for (const c of W.cars) if (!c.out) this.driveIn(c, dt);
    const left = W.men.filter((p) => !this.out(p)).length + W.cars.filter((c) => !c.out).length;
    const mine = (this.crews.get(s.id) || []).filter((p) => p.turf && p.turf.k === 'P' && !p.dead && !p.downed).length;
    g.hud.objective(W.attack
      ? `Défendez ${s.name} contre ${this.gangName(W.k)} · vague ${W.wave}/${W.waves} · ${left} en face${mine ? ` · ${mine} des vôtres debout` : ''}`
      : `Prenez ${s.name} à ${this.gangName(W.k)} · vague ${W.wave}/${W.waves} · ${left} en face`);
    if (pl.dead) return; // (reset() ends it)
    W.awayT = d > WAR_R || g.interior ? W.awayT + dt : 0;
    if (W.awayT > 0) g.hud.timer(Math.max(0, 10 - W.awayT));
    else if (W.timer) g.hud.timer(null);
    W.timer = W.awayT > 0;
    if (W.awayT > 10) { this.endWar(false, W.attack ? `Vous avez lâché ${s.name}.` : `Vous avez quitté ${s.name} : la guerre est perdue.`); return; }
    if (W.attack && mine === 0 && W.t > 5 && d > 60) { this.endWar(false, `Vos gars sont tombés : ${s.name} est perdue.`); return; }
    if (left > 0) return;
    if (W.wave >= W.waves) { this.endWar(true); return; }
    if (W.gapT <= 0) {
      W.gapT = rnd.range(6, 9);
      g.hud.toast(W.wave === 1 ? 'Ils appellent du renfort… Restez sur la place.' : 'Encore du monde qui arrive !');
    }
    if ((W.gapT -= dt) > 0) return;
    W.gapT = 0;
    W.wave++;
    this.sendWave(W);
  }

  sendWave(W) {
    const big = W.wave >= W.waves;
    this.footGroup(W, big ? 2 : 3);
    this.carGroup(W, 3);
    if (big && !W.attack) this.carGroup(W, 3);
    this.game.audio.tone(330, 0.15, 0.05, 'square');
  }

  // Men on foot, in from a side street out of his sight.
  footGroup(W, n) {
    const g = this.game, grid = g.grid, s = W.s;
    let spot = null;
    for (let k = 0; k < 40 && !spot; k++) {
      const a = rnd() * Math.PI * 2, r = rnd.range(45, 75);
      const q = grid.landing(s.cx + Math.sin(a) * r, s.cz + Math.cos(a) * r, 8);
      if (!q || !grid.reachable(q.x, q.z)) continue;
      if (k < 30 && this.seen(q.x, q.z)) continue;
      spot = q;
    }
    if (!spot) return;
    for (let i = 0; i < n; i++) {
      const q = grid.landing(spot.x + rnd.range(-2, 2), spot.z + rnd.range(-2, 2), 4) || spot;
      const p = this.make(q.x, q.z, W.k, s);
      p.turf.st = 'run'; p.alerted = true; p.turf.gun = i === 0 && rnd() < 0.5 ? 'smg' : 'pistol';
      this.arm(p, p.turf.gun);
      W.men.push(p);
    }
  }

  // A car of them, from further off on the roads.
  carGroup(W, n) {
    const g = this.game, grid = g.grid, s = W.s;
    let spot = null;
    for (let k = 0; k < 300 && !spot; k++) {
      const a = rnd() * Math.PI * 2, r = rnd.range(85, 150);
      const px = s.cx + Math.sin(a) * r, pz = s.cz + Math.cos(a) * r;
      if (grid.type(px, pz) !== T.ROAD || grid.distE(px, pz) < 2.5 || !grid.reachable(px, pz)) continue;
      if (g.vehicles.some((v) => Math.abs(v.x - px) < 8 && Math.abs(v.z - pz) < 8)) continue;
      if (k < 250 && this.seen(px, pz)) continue;
      spot = { x: px, z: pz };
    }
    if (!spot) { this.footGroup(W, n); return; }
    const v = new Vehicle('berline', spot.x, spot.z, g.traffic.roadDir(spot.x, spot.z), GANGS[W.k].paint);
    v.mission = true; v.turfCar = true;
    g.addVehicle(v);
    const dr = this.make(v.x, v.z, W.k, s);
    dr.inVehicle = v; v.driver = dr; dr.alerted = true; dr.turf.st = 'fight';
    v.ai = new Driver(v, { mode: 'follow', cruise: 17 });
    v.ai.target = { x: s.cx, z: s.cz };
    W.cars.push({ v, dr, n, t: 0, slowT: 0, out: false });
    W.men.push(dr);
  }

  driveIn(c, dt) {
    const g = this.game, v = c.v, s = this.war.s;
    c.t += dt;
    if (v.removed) { c.out = true; return; }
    if (!c.dr || c.dr.dead || c.dr.inVehicle !== v || v.driver !== c.dr) { c.out = true; if (v.ai) v.ai = null; return; }
    const d = dist(v.x, v.z, s.cx, s.cz), pl = g.player;
    if (v.ai) v.ai.target = d < 40 && dist(pl.x, pl.z, s.cx, s.cz) < 40 ? { x: pl.x, z: pl.z } : { x: s.cx, z: s.cz };
    c.slowT = v.speed < 1.5 && c.t > 4 ? c.slowT + dt : 0;
    if (d < 22 || dist(v.x, v.z, pl.x, pl.z) < 16 || c.slowT > 2.5 || c.t > 50 || v.dead || v.health < v.maxHealth * 0.25 || v.plunge) this.bail(c);
  }

  bail(c) {
    const g = this.game, v = c.v, W = this.war;
    c.out = true;
    v.ai = null;
    if (v.plunge) return;
    const outP = [];
    if (v.driver && v.driver !== 'player' && !v.driver.dead) outP.push(v.driver);
    v.driver = null;
    if (!v.dead) for (let i = 1; i < c.n; i++) outP.push(this.make(v.x, v.z, W.k, W.s));
    let side = 1;
    for (const p of outP) {
      p.inVehicle = null;
      const q = v.doorPoint(side); side = -side;
      const L = !g.grid.blocked(q.x, q.z) ? q : g.grid.landing(q.x, q.z, 4) || q;
      p.x = L.x; p.z = L.z; p.sync();
      p.turf.st = 'fight'; p.alerted = true; p.turf.gun = rnd() < 0.35 ? 'smg' : 'pistol';
      this.arm(p, p.turf.gun);
      if (!W.men.includes(p)) W.men.push(p);
    }
    if (outP.length && g.audio.door) g.audio.door();
  }

  dropCar(c) {
    const g = this.game, v = c.v;
    if (!v || v.removed) return;
    v.ai = null; v.mission = false; v.turfCar = false;
    if (v.driver && v.driver !== 'player' && v.driver.turf) { const p = v.driver; v.driver = null; p.inVehicle = null; this.release(p, true); }
    if (g.player.vehicle === v) return;
    if (!this.seen(v.x, v.z) && dist(v.x, v.z, g.player.x, g.player.z) > 60) g.removeVehicle(v);
    else v.parked = true;
  }

  endWar(won, msg) {
    const g = this.game, W = this.war;
    if (!W) return;
    const s = W.s;
    this.war = null;
    g.hud.objective(null); g.hud.timer(null);
    for (const c of W.cars) this.dropCar(c);
    for (const p of W.men) if (!p.removed && p.turf) this.release(p, !won);
    if (won) {
      if (!W.attack) {
        this.own[s.id] = 'P';
        this.due[s.id] = 0; this.at[s.id] = this.hours();
        this.won++;
        // (the gang's stash, left behind on the square)
        const cash = 500 + rnd.int(0, 6) * 100;
        g.pickups.dropCash(s.cx, s.cz, cash, null, 0);
        g.hud.toast(`${s.name[0].toUpperCase() + s.name.slice(1)} est à vous ! Leur caisse est restée sur la place (${formatMoney(cash)}). Vos gars arrivent.`);
        g.stats.turfTaken = (g.stats.turfTaken || 0) + 1;
        this.after(5, () => { if (!g.player.dead) g.phone.text(s.lead, `C’est ${s.lead}. Lulu m’envoie avec deux gars : on tient ${s.name} pour toi. Passe prendre la recette quand tu veux.`, { label: `Itinéraire vers ${s.name}`, act: () => g.phone.route({ x: s.cx, z: s.cz }, s.name) }); });
        if (this.held.length === this.spots.length) this.after(9, () => { if (!g.player.dead) g.phone.text('Lulu', 'Les six places. Tout Lyon sait qui tient la rue, maintenant. Respect, mon grand.'); });
      } else {
        const bonus = s.rate;
        this.accrue(s); this.due[s.id] = Math.min(s.rate * DAYS_KEPT, (this.due[s.id] || 0) + bonus);
        g.hud.toast(`${s.name[0].toUpperCase() + s.name.slice(1)} tient bon ! ${s.lead} garde ${formatMoney(bonus)} de plus pour vous.`);
        g.stats.turfDefended = (g.stats.turfDefended || 0) + 1;
      }
      g.audio.cash();
      if (g.partner && g.partner.active && g.partner.st === 'with' && !g.partner.p.inVehicle) g.speech.say(g.partner.p, 'On l’a fait ! La place est à nous.', { force: true });
    } else {
      if (W.attack) { this.lose(s, W.k, true); }
      if (msg) g.hud.toast(msg);
      g.audio.fail();
    }
    // (his crew walking in from a side street)
    if (won && !W.attack) this.after(4, () => { if (this.owner(s) === 'P' && !this.crews.get(s.id) && !this.war && dist(g.player.x, g.player.z, s.cx, s.cz) < SPAWN_R) this.crews.set(s.id, this.arriveCrew(s)); });
    this.attackT = Math.max(this.attackT, 420 + rnd() * 300);
    g.persist();
  }

  lose(s, k, quiet) {
    const g = this.game;
    if (s.k === k) delete this.own[s.id]; else this.own[s.id] = k;
    this.due[s.id] = 0;
    const list = this.crews.get(s.id);
    if (list) { for (const p of list) this.release(p, true); this.crews.delete(s.id); }
    if (!quiet) g.hud.toast(`${s.name[0].toUpperCase() + s.name.slice(1)} est retombée aux mains de ${this.gangName(k)}.`);
    g.stats.turfLost = (g.stats.turfLost || 0) + 1;
  }

  // ---- Their counter-attacks ---------------------------------------------------------------
  scheduleAttack(dt) {
    if (!this.ready()) return;
    if ((this.attackT -= dt) > 0) return;
    this.attackT = 600 + rnd() * 480;
    const g = this.game, pl = g.player, list = this.held;
    const s = list[Math.floor(rnd() * list.length)];
    const k = s.k;
    this.place(s);
    this.attack = { s, k, T: ATTACK_T };
    if (dist(pl.x, pl.z, s.cx, s.cz) < 90) { this.startAttack(); return; }
    g.phone.text(s.lead, `Patron ! ${this.gangName(k, true)} débarque sur ${s.name}, en voiture, armés. On tient pas sans toi. Viens vite !`,
      { label: `Itinéraire vers ${s.name}`, act: () => g.phone.route({ x: s.cx, z: s.cz }, s.name) });
    g.hud.toast(`${s.name[0].toUpperCase() + s.name.slice(1)} est attaquée !`);
  }

  updateAttack(dt) {
    const g = this.game, A = this.attack, s = A.s, pl = g.player;
    if (this.owner(s) !== 'P') { this.attack = null; if (!g.missions.active) { g.hud.timer(null); g.hud.objective(null); } return; }
    // (on a hospital bed, in a cell: his men hold on till he is out)
    if (pl.dead || (g.custody && g.custody.C && g.custody.C.ph !== 'loose')) {
      if (!A.held) { A.held = true; if (!g.missions.active) { g.hud.timer(null); g.hud.objective(null); } }
      return;
    }
    A.held = false;
    A.T -= dt;
    if (!g.missions.active) {
      g.hud.objective(`Défendez ${s.name} : ${this.gangName(A.k)} attaque`);
      g.hud.timer(Math.max(0, A.T));
    }
    if (!pl.dead && !g.interior && dist(pl.x, pl.z, s.cx, s.cz) < 80) { this.startAttack(); return; }
    if (A.T > 0) return;
    this.attack = null;
    if (!g.missions.active) { g.hud.timer(null); g.hud.objective(null); }
    this.lose(s, A.k, true);
    if (!pl.dead) g.phone.text(s.lead, `On a dû lâcher ${s.name}, patron. Deux de mes gars à l’hosto. C’est ${this.gangName(A.k)} qui tient le coin, maintenant.`);
    g.audio.fail();
    g.persist();
  }

  startAttack() {
    const g = this.game, A = this.attack, s = A.s;
    this.attack = null;
    g.hud.timer(null);
    this.war = { s, k: A.k, attack: true, wave: 1, waves: 2, men: [], cars: [], awayT: 0, gapT: 0, t: 0 };
    // (his men stand by on the square)
    if (!this.crews.get(s.id)) { this.place(s); this.crews.set(s.id, this.spawnCrew(s, 'P')); }
    this.footGroup(this.war, 2);
    this.carGroup(this.war, 3);
    g.hud.toast(`Ils arrivent ! Défendez ${s.name}.`);
    g.audio.tone(220, 0.3, 0.06, 'sawtooth');
  }

  // ---- Map -----------------------------------------------------------------------------------
  drawMinimap(ctx, P, zoom, dot, flash) {
    if (!this.told) return;
    const W = this.war, A = this.attack;
    for (const s of this.spots) {
      const k = this.owner(s), hot = (W && W.s === s) || (A && A.s === s);
      const [x, z] = P(s.cx, s.cz), [x2] = P(s.cx + 38, s.cz);
      const r = Math.max(6 * zoom, Math.abs(x2 - x));
      ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2);
      ctx.fillStyle = hot && flash ? 'rgba(255,255,255,0.22)' : GANGS[k].color + '30'; ctx.fill();
      ctx.lineWidth = 2 * zoom; ctx.strokeStyle = hot && flash ? '#ffffff' : GANGS[k].color + 'b0'; ctx.stroke();
    }
    if (W) for (const p of W.men) if (!p.dead && !p.removed && !p.downed && !p.inVehicle && p.alerted) dot(p.x, p.z, 2.6, '#ff3030', null);
    if (W) for (const c of W.cars) if (!c.out && !c.v.removed) dot(c.v.x, c.v.z, 4, '#ff3030', '#000');
  }
}
