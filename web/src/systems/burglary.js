// Night burglaries, as in San Andreas and the home invasions of GTA 6:
// between 22 h and 5 h the city's flats are dark and their owners asleep.
// Sami, of the Gerland garage, buys whatever comes out of them; he says so
// once the story is under way (an SMS, then on his line).
//  - the door: at a building's street door, Y picks the lock (three pins
//    on the timing bar; a miss scrapes and wakes the landing, three and
//    the neighbour across shouts; a passer-by who sees it calls);
//  - inside (burgleDefs.js): the lights out, one or two sleepers in the
//    bedroom, a noise gauge. Walking makes a little noise, running a lot,
//    C (crouched walk) almost none; nearer the bed counts more; a light
//    switched on, a blow, a shot wake them at once. Woken: one phones the
//    police (a gun on them stops the call while it stays on them), the
//    husband may come at him with a bat or a hunting rifle;
//  - the loot: small things (jewels, watch, laptop, the wallet's cash) go
//    in the bag; big ones (television, hi-fi, painting, case of
//    Côte-Rôtie, espresso machine, silver, racing bike, game console) are
//    carried one at a time in both hands, slow, no running, no gun, to a
//    car's boot (a van holds most). G sets one down; seen in the street
//    at 3 a.m. with a television, someone may call; the door stays ajar
//    for the next trip until the owners wake;
//  - Sami: drive in to the Gerland garage, he takes all of it, boot and bag;
//  - dawn: at 6 h the alarm clock rings and the owners get up.
//
// Asleep, the owners are shapes under the duvet (burgleDefs.js); woken,
// they get up as people. Interior NPC field: n.resident (off the hold-up's
// hands-up code: a gun on them is handled here).

import * as THREE from 'three';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { dist, dampAngle, clamp, formatMoney, makeRng, hashString } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xb0e9a1);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const NIGHT_FROM = 22, NIGHT_TO = 5; // (game hours: doors can be picked)
const DAWN = 6; // the alarm clock
const KINDS = new Set(['appart1', 'appart2', 'loft', 'haussmann', 'studio']);

// What a flat may hold: small (in the bag) or big (carried). Values are
// what Sami pays.
export const LOOT = {
  portefeuille: { name: 'le portefeuille', small: true, cash: [30, 180], p: 0.85, t: 1.1, label: 'Fouiller le vide-poche' },
  bijoux: { name: 'le coffret à bijoux', small: true, v: [400, 1400], p: 0.75, t: 2.2, label: 'Vider le coffret à bijoux' },
  montre: { name: 'une montre en or', small: true, v: [250, 900], p: 0.55, t: 1.0, label: 'Prendre la montre' },
  ordinateur: { name: 'un ordinateur portable', small: true, v: [250, 520], p: 0.7, t: 1.4, label: 'Prendre l’ordinateur portable' },
  tele: { name: 'la télévision', v: [300, 480], p: 0.9, t: 2.0, heavy: true, label: 'Débrancher la télévision' },
  hifi: { name: 'la chaîne hi-fi', v: [180, 420], p: 0.6, t: 1.8, heavy: true, label: 'Prendre la chaîne hi-fi et la platine' },
  console: { name: 'la console de jeux', v: [150, 300], p: 0.6, t: 1.2, label: 'Débrancher la console de jeux' },
  tableau: { name: 'le tableau', v: [60, 2600], p: 0.6, t: 1.6, label: 'Décrocher le tableau' },
  vin: { name: 'la caisse de Côte-Rôtie', v: [280, 640], p: 0.55, t: 1.2, heavy: true, label: 'Prendre la caisse de Côte-Rôtie' },
  argenterie: { name: 'l’argenterie', v: [200, 520], p: 0.5, t: 1.6, label: 'Ramasser l’argenterie du buffet' },
  expresso: { name: 'la machine à expresso', v: [150, 320], p: 0.6, t: 1.4, label: 'Prendre la machine à expresso' },
  velo: { name: 'le vélo de course', v: [450, 1100], p: 0.45, t: 1.4, heavy: true, label: 'Prendre le vélo de course en carbone' },
};
// What a boot holds (big things; the small ones are in his bag).
const CAP = { utilitaire: 8, fourgon: 12, depanneuse: 3, benne: 6, berline: 3, taxi: 3, police: 3, citadine: 2, sportive: 1 };

const WOKE_CALL = ['Au voleur ! Au voleur !', 'Il y a quelqu’un dans l’appartement !', 'Chéri ! Réveille-toi ! Quelqu’un !', 'Allô, la police ? On nous cambriole !'];
const WOKE_MAN = ['Qu’est-ce que vous foutez chez moi ?!', 'Sors de chez moi !', 'Je vais t’apprendre, moi !'];
const SNORES = 3.2;

// The sleeper, the woken owner on the phone, the one who hides.
function residentThink(I, n, dt) {
  const g = I.game, Bu = g.burglary, p = n.ped, pl = g.player;
  if (p.state === 'hands') p.state = 'post'; // (the hold-up code's: the gun is handled here)
  const face = Math.atan2(pl.x - p.x, pl.z - p.z);
  if (n.react === 'call') {
    // (a gun on them: the phone comes down, hands up, while it stays on them)
    if (Bu.aimedAt(p)) { n.heldT = 1.2; if (!n.handsSaid) { n.handsSaid = true; g.speech.say(p, pick(['Ne tirez pas ! Prenez tout !', 'Pitié ! On ne dira rien !', 'D’accord, d’accord ! Je raccroche !']), { force: true }); } }
    if ((n.heldT -= dt) > 0) { p.speed = 0; p.heading = dampAngle(p.heading, face, 6, dt); return 'hands'; }
    if (n.callT > 0 && !n.called) {
      if (!I.moveNpc(n, n.hide.x, n.hide.z, 2.6, dt) && p.speed > 0) return 'run';
      p.speed = 0;
      if ((n.callT -= dt) <= 0) Bu.called(n);
      return 'phone';
    }
    p.speed = 0;
    return 'crouch';
  }
  return 'crouch';
}

export class Burglary {
  constructor(game) {
    this.game = game;
    this.told = false;
    this.tellT = 300;
    this.homes = new Map(); // door key → what this flat had and has left (this night)
    this.bag = []; // small things in his bag, for Sami
    this.carry = null; // the big thing in his hands
    this.drops = []; // big things set down in the street
    this.pick = null; // the lock being picked
    this.visit = null; // inside: { shop, key, home, sleepers }
    this.noise = 0;
    this.later = [];
    this.loadTo = null;
    this.dropTo = null;
    this.seenT = 0;
    this.el = null;
  }

  after(t, fn) { this.later.push({ at: this.game.time + t, fn }); }

  // ---- Save --------------------------------------------------------------------
  store() {
    return { told: this.told, bag: this.bag.map((b) => ({ id: b.id, value: b.value })) };
  }

  load(d) {
    this.reset(true);
    this.told = !!(d && d.told);
    this.tellT = 300;
    this.homes.clear();
    this.bag = d && Array.isArray(d.bag) ? d.bag.filter((b) => LOOT[b.id]).map((b) => ({ id: b.id, name: LOOT[b.id].name, value: Math.max(0, Math.round(+b.value || 0)) })) : [];
  }

  // Death, arrest: what is in his hands is lost, the bag too (the police
  // or the hospital keep it); the lock in progress drops.
  reset(quiet = false) {
    const g = this.game;
    if (this.pick) this.endPick();
    if (this.carry) this.setCarry(null);
    for (const d of this.drops) d.mesh.removeFromParent();
    this.drops = [];
    if (!quiet && this.bag.length) g.hud.toast('Le sac du cambriolage est perdu.');
    if (!quiet) this.bag = [];
    this.later = [];
    this.gauge(null);
  }

  night() {
    const t = this.game.sky.time;
    return t >= NIGHT_FROM || t < NIGHT_TO;
  }

  // A flat behind this door (a building's street door, not a shop).
  burglable(s) {
    return !!(s && s.door && (s.real || (s.door.generic && s.def.home && KINDS.has(s.def.id))));
  }

  // Every real building door of the city (the BAN numbers on the walls,
  // world.entranceDoors) whose way out is the street, not a shop's: in
  // 16 m buckets.
  doors() {
    if (this._doors) return this._doors;
    const g = this.game, grid = g.grid, list = [], cells = new Map();
    const shops = g.interiors.shops.map((s) => s.door);
    for (const d of g.world.entranceDoors || []) {
      if (!d.num) continue;
      const x = d.x + d.nx * 1.0, z = d.z + d.nz * 1.0;
      const ex = x + d.nx * 1.4, ez = z + d.nz * 1.4; // (where interiors.leave sets him down)
      // (a street bin by the door gives way to it)
      if (g.world.furniture && g.world.furniture.clearBinsAt) g.world.furniture.clearBinsAt(ex, ez);
      if (!grid.reachable(ex, ez) || !grid.standI(grid.ix(ex), grid.iz(ez), 1, true)) continue;
      if (shops.some((q) => Math.abs(q.x - x) < 4 && Math.abs(q.z - z) < 4)) continue;
      const door = { x, z, nx: d.nx, nz: d.nz, label: `Immeuble, n° ${d.num}`, generic: true };
      list.push(door);
      const k = Math.floor(x / 16) * 65536 + Math.floor(z / 16);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(door);
    }
    this._cells = cells;
    this._doors = list;
    return list;
  }

  // The building door he stands at (a flat's shop door first).
  doorAt() {
    const g = this.game, pl = g.player, I = g.interiors;
    const s = I.nearDoor();
    if (s) return this.burglable(s) ? s : null;
    this.doors();
    const cx = Math.floor(pl.x / 16), cz = Math.floor(pl.z / 16);
    let best = null, bd = 1.5;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const d of this._cells.get((cx + i) * 65536 + cz + j) || []) {
        const dd = dist(d.x, d.z, pl.x, pl.z);
        if (dd < bd) { bd = dd; best = d; }
      }
    }
    if (!best) return null;
    return best.shop || (best.shop = { door: best, def: { id: 'immeuble', home: true }, real: true });
  }

  key(s) { return `${Math.round(s.door.x)}:${Math.round(s.door.z)}`; }

  // The game day of this night (from 22 h it is the next one's).
  nightKey() {
    const g = this.game, d = g.sky.date;
    const day = d ? Math.floor(d.getTime() / 864e5) : 0;
    return day + (g.sky.time >= 12 ? 1 : 0);
  }

  home(s) {
    const k = this.key(s), nk = this.nightKey();
    let h = this.homes.get(k);
    if (!h || h.night !== nk) {
      // What this flat has: the same every night (its people), less what
      // was taken; who sleeps and how deep, drawn by its door.
      const r = makeRng((hashString(k) ^ (nk * 2654435761)) >>> 0);
      const rich = 0.8 + r() * 0.9;
      const present = new Set();
      for (const [id, L] of Object.entries(LOOT)) if (r() < L.p) present.add(id);
      const away = r() < 0.12;
      h = { night: nk, k, rich, present, taken: new Set(), values: {}, sleepers: away ? 0 : r() < 0.6 ? 2 : 1, deep: 0.75 + r() * 0.5, man: r(), woke: false, open: false, called: false };
      for (const id of present) { const L = LOOT[id]; h.values[id] = L.cash ? Math.round(L.cash[0] + r() * (L.cash[1] - L.cash[0])) : Math.round((L.v[0] + r() * (L.v[1] - L.v[0])) * (L.small ? 1 : rich) / 10) * 10; }
      this.homes.set(k, h);
      if (this.homes.size > 60) this.homes.delete(this.homes.keys().next().value);
    }
    return h;
  }

  ready() {
    const g = this.game, pl = g.player;
    return !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !(g.arrest && g.arrest.A);
  }

  // ---- The game's tick ---------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player;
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
    if (this.pick) { this.updatePick(dt); return; }
    if (g.interior) return;
    if (this.carry) this.updateCarry(dt);
    else if (this.drops.length) this.updateDrops();
    // Y at a building door, at night: the lock.
    if (!pl.vehicle && !pl.dead && !pl.busy && !this.carry && !pl.swim && this.night()) {
      const s = this.doorAt();
      if (s && s.real && !this.dropTo && !g.hud.helpLocked) g.hud.help(this.doorHelp(s));
      if (s && g.input.take('KeyY')) this.tryDoor(s);
    } else if (!pl.vehicle && !pl.busy && !this.carry && g.input.take('KeyY')) {
      const s = g.interiors.nearDoor();
      if (this.burglable(s)) this.tryDoor(s);
    }
  }

  // The prompt at a building's door (interiors.js).
  doorHelp(s) {
    if (!this.told || !this.burglable(s)) return null;
    const h = this.homes.get(this.key(s));
    if (!this.night()) return null;
    const e = s.real ? '' : `E : entrer — ${s.door.label} · `;
    if (h && h.night === this.nightKey() && h.open && !h.woke) return `${e}Y : retourner dans l’appartement entrouvert${s.real ? ` (${s.door.label})` : ''}`;
    if (h && h.night === this.nightKey() && h.woke) return s.real ? `${s.door.label} : de la lumière aux fenêtres, ils sont réveillés` : `E : entrer — ${s.door.label}`;
    return `${e}Y : crocheter un appartement${s.real ? ` — ${s.door.label}` : ''} (cambriolage)`;
  }

  tell() {
    const g = this.game, d = g.world.pois.garage;
    this.told = true;
    g.phone.text('Sami, Garage Gerland', 'Un client à moi rachète tout ce qui sort des appartements, la nuit : télés, bijoux, tableaux, bons vins, vélos. Entre 22 h et 5 h, les gens dorment. Prends un utilitaire (je t’en livre un si tu veux), crochète une porte d’immeuble (Y), et pas un bruit : marche accroupi (C), loin du lit. Je te reprends tout au garage, sans questions.',
      d ? { label: 'Itinéraire vers le Garage Gerland', act: () => g.phone.route(d, 'Garage Gerland') } : null);
  }

  // Sami's line (phone.js, his call).
  phoneRows(phone, say) {
    const g = this.game, d = g.world.pois.garage;
    if (!this.told) return;
    const n = this.carriedCount();
    if (n) {
      say(`T’as de la marchandise ? ${n} objet${n > 1 ? 's' : ''}, ramène tout au garage, je paie cash.`);
      if (d) phone.row('Itinéraire vers le garage (receleur)', `${n} objet${n > 1 ? 's' : ''} à écouler`, '➤', () => { phone.route(d, 'Garage Gerland'); phone.close(); });
    } else if (!this.night()) say('Les appartements, c’est la nuit : entre 22 h et 5 h. Prends un utilitaire, je rachète tout.');
  }

  carriedCount() {
    const g = this.game, v = g.player.vehicle || g.player.lastVehicle;
    return this.bag.length + (v && v.burgle ? v.burgle.length : 0) + (this.carry ? 1 : 0);
  }

  // ---- The lock ---------------------------------------------------------------
  tryDoor(s) {
    const g = this.game, pl = g.player;
    if (!this.night()) { g.hud.toast(g.sky.time < 12 ? 'Il fait jour : les gens sont réveillés. Revenez entre 22 h et 5 h.' : 'Trop tôt : les gens ne dorment pas encore. Revenez à partir de 22 h.'); g.audio.click(); return; }
    if (g.missions.active) { g.hud.toast('Pas pendant une mission.'); return; }
    if (g.police.wanted > 0) { g.hud.toast('Avec la police aux trousses ? Semez-la d’abord.'); g.audio.fail(); return; }
    const h = this.home(s);
    if (h.woke) { g.hud.toast(h.called ? 'Des voix, la lumière sur le palier : la police est déjà passée ici cette nuit.' : 'Les propriétaires sont réveillés. Pas cet appartement, pas cette nuit.'); g.audio.click(); return; }
    if (h.open) { this.enter(s); return; }
    // (somebody in the street watching him at it)
    let witness = null;
    for (const p of g.peds.list) {
      if (p.dead || p.removed || p.inVehicle || p.managed || p.ally || p.cop) continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d < 13 && d > 0.5 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) { witness = p; break; }
    }
    this.pick = { s, h, pin: 0, k: 0, fails: 0, zone: this.pinZone(0), witness, wT: witness ? 3 + rnd() * 3 : 0 };
    pl.busy = true; pl.busyAnim = 'work';
    pl.busyHeading = Math.atan2(-s.door.nx, -s.door.nz);
    g.audio.click();
    g.hud.toast('Vous sortez le crochet et la clé de tension. Trois goupilles : E au bon moment.');
  }

  pinZone(i) {
    const w = 0.15 - i * 0.025, c = 0.45 + rnd() * 0.35;
    return [c - w / 2, c + w / 2];
  }

  updatePick(dt) {
    const g = this.game, P = this.pick, pl = g.player;
    if (pl.dead || pl.vehicle || g.interior) { this.endPick(); return; }
    // (the passer-by makes up his mind)
    if (P.witness && P.wT > 0 && (P.wT -= dt) <= 0) {
      const w = P.witness;
      if (!w.dead && !w.removed && rnd() < 0.65) {
        if (g.speech) g.speech.say(w, pick(['Eh ! Qu’est-ce que vous faites ?!', 'Je vous vois ! J’appelle la police !', 'Allô ? Un type force une porte…']), { force: true });
        this.after(5, () => { if (!pl.dead && g.police.wanted < 1) { g.police.setWanted(1, P.s.door.x, P.s.door.z); g.hud.toast('Un passant a appelé la police : un homme force une porte d’immeuble.'); } });
      }
    }
    P.k += dt * (0.75 + P.pin * 0.22);
    g.hud.meter(`Crochetage : goupille ${P.pin + 1} / 3`, P.k, P.zone);
    if (!(g.input.hit('KeyE') || P.k >= 1.08)) return;
    g.input.pressed.delete('KeyE'); // (spent on the pin, not on a door or a car)
    const ok = P.k >= P.zone[0] && P.k <= P.zone[1];
    if (ok) {
      g.audio.tone(1900, 0.04, 0.05, 'square');
      P.pin++;
      if (P.pin >= 3) {
        const s = P.s;
        P.h.open = true;
        this.endPick();
        g.stats.locksPicked = (g.stats.locksPicked || 0) + 1;
        g.audio.tone(700, 0.08, 0.06, 'square'); g.audio.tone(420, 0.1, 0.05, 'square', 0.09);
        this.enter(s);
        return;
      }
    } else {
      P.fails++;
      g.audio.noiseBurst(0.14, 3200, 0.12, 0.8, 'highpass');
      if (P.fails >= 3) {
        const s = P.s, h = P.h;
        this.endPick();
        h.woke = true;
        g.hud.toast('Le crochet ripe une fois de trop. Une lumière s’allume sur le palier : « Qui est là ?! » Filez !');
        if (rnd() < 0.5) this.after(6, () => { if (!pl.dead && g.police.wanted < 1) { g.police.setWanted(1, s.door.x, s.door.z); g.hud.toast('Un voisin a appelé la police.'); } });
        return;
      }
      g.hud.toast(P.fails === 1 ? 'Ça racle… La goupille retombe. Recommencez.' : 'Encore raté. Un chien aboie dans l’immeuble.');
    }
    P.k = 0;
    P.zone = this.pinZone(P.pin);
  }

  endPick() {
    const pl = this.game.player;
    this.pick = null;
    pl.busy = false; pl.busyHeading = undefined;
    this.game.hud.meter(null);
  }

  enter(s) {
    const g = this.game, I = g.interiors, room = I.burgleRoom;
    if (!room) return;
    I.enter({ def: room.def, B: room.B, door: s.door, index: room.index, burgle: this.key(s), from: s });
  }

  // ---- Inside (burgleDefs.js hooks) -------------------------------------------------
  onEnter(I) {
    const g = this.game, shop = I.current, B = shop.B, h = this.home(shop.from);
    this.ensureActs(B);
    this.visit = { shop, h, beds: [], sleepers: [], snoreT: 1, dawn: false, lights: false, near: 0 };
    this.noise = 0;
    for (const sl of B.lootSlots) sl.mesh.visible = h.present.has(sl.id) && !h.taken.has(sl.id);
    I.placeLights(B, B.nightLights);
    B.lightsOff = false;
    // The owners in bed (as many as live here this night): shapes under the
    // duvet until they wake (wake spawns them).
    const k = h.woke ? 0 : h.sleepers;
    B.residents.forEach((r, i) => {
      const on = i < k;
      B.sleepers[i].visible = on;
      if (on) this.visit.beds.push(r);
    });
    this.gauge(0);
    if (!h.open) h.open = true;
    g.stats.burglaries = (g.stats.burglaries || 0) + (h.entered ? 0 : 1);
    h.entered = true;
    if (!k) g.hud.toast('Personne : les volets clos, le frigo vide. Les propriétaires sont en vacances.');
    else this.after(1.5, () => { if (this.visit && this.visit.h === h) g.hud.toast(k > 1 ? 'Deux ronflements au fond. Sac à dos, C pour marcher sans bruit, et rien qui tombe.' : 'Un ronflement au fond. C pour marcher sans bruit, loin du lit.'); });
  }

  onLeave(I) {
    const g = this.game, V = this.visit;
    this.gauge(null);
    if (!V) return;
    this.visit = null;
    // (the owner on the phone when he went: the call goes through)
    for (const n of V.sleepers) if (!n.ped.dead && n.react === 'call' && !n.called && !V.h.called) {
      V.h.called = true;
      const door = V.shop.door;
      this.after(4, () => { if (!g.player.dead && g.police.wanted < 2) { g.police.setWanted(2, door.x, door.z); g.hud.toast('Les propriétaires ont appelé la police : cambriolage en cours.'); } });
      break;
    }
    void I;
  }

  // Each frame inside: the noise, the sleepers, the dawn.
  indoor(I, dt) {
    const g = this.game, V = this.visit, pl = g.player;
    if (!V) return;
    const B = I.current.B;
    // G: what is in his arms goes back where it was.
    if (this.carry && g.input.take('KeyG') && !pl.busy) {
      const C = this.carry, sl = C.slot;
      this.setCarry(null);
      if (sl && B.lootSlots.includes(sl)) { sl.mesh.visible = true; V.h.taken.delete(sl.id); V.h.values[sl.id] = C.value; V.h.present.add(sl.id); }
      g.audio.noiseBurst(0.15, 400, 0.08);
      this.noise += 4;
    }
    this.placeCarry();
    if (this.carry && !g.hud.helpLocked && !pl.busy) g.hud.help(`${cap(this.carry.name)} dans les bras : dehors, au coffre d’une voiture · G : le reposer`);
    // The nearest sleeper (noise carries further near the bed).
    let dn = Infinity;
    if (!V.h.woke) for (const r of V.beds) dn = Math.min(dn, dist(B.ox + r.bed.x, B.oz + r.bed.z, pl.x, pl.z));
    if (dn < Infinity) {
      const f = clamp(1.7 - dn / 7, 0.35, 1.7) * (V.lights ? 1.6 : 1) / V.h.deep;
      const sp = pl.speed || Math.hypot(pl.vx || 0, pl.vz || 0);
      let add = 0;
      if (sp > 4.5) add = 30;
      else if (sp > 0.3 && !pl.sneak) add = 7;
      else if (sp > 0.3) add = 0.6;
      if (this.carry && sp > 0.3) add += LOOT[this.carry.id].heavy ? 5 : 2;
      if (pl.punchT > 0 && !V.punch) { V.punch = true; this.noise += 30 * f; } else if (!(pl.punchT > 0)) V.punch = false;
      if (dn < 1.3) V.near += dt; else V.near = 0;
      if (V.near > 1.5) add += 25;
      this.noise = add ? this.noise + add * f * dt : Math.max(0, this.noise - 4 * dt);
      // (snores, louder the closer he is)
      if ((V.snoreT -= dt) <= 0) { V.snoreT = SNORES + rnd() * 1.5; if (dn < 9) g.audio.noiseBurst(1.1, 180, 0.05 * clamp(1.3 - dn / 9, 0.2, 1), 0.6); }
      if (I.alarmed || g.stats.shots > (V.shots ?? (V.shots = g.stats.shots))) this.noise = 100;
      if (g.sky.time >= DAWN && g.sky.time < NIGHT_FROM && !V.dawn) { V.dawn = true; g.audio.tone(880, 0.2, 0.05, 'square'); g.audio.tone(880, 0.2, 0.05, 'square', 0.4); g.hud.toast('BIP BIP BIP… Le réveil sonne : 6 h !'); this.noise = 100; }
      if (this.noise >= 100) this.wake(I);
      this.gauge(Math.min(1, this.noise / 100));
    } else this.gauge(V.beds.length ? null : 0);
  }

  wake(I) {
    const g = this.game, V = this.visit;
    if (!V || V.h.woke) return;
    V.h.woke = true;
    this.noise = 100;
    this.gauge(null);
    g.stats.burglarWoke = (g.stats.burglarWoke || 0) + 1;
    const B = I.current.B;
    // Out of bed, each on their side.
    const live = V.beds.map((r, i) => {
      B.sleepers[i].visible = false;
      const x = B.ox + r.x, z = B.oz + r.z;
      const p = new Ped(g, x, z, { outfit: { ...randomOutfit(), ...r.outfit, matchLook: true }, persistent: true });
      p.managed = true;
      p.heading = Math.atan2(g.player.x - x, g.player.z - z);
      p.state = 'post';
      p.health = 60;
      p.speaker = r.name;
      p.h.gun.visible = false;
      g.peds.list.push(p);
      const n = { ped: p, role: 'resident', home: { x, z, heading: p.heading }, name: r.name, state: 'burgle', timer: 0, zone: null, data: { sleeper: r.k }, resident: true, think: residentThink };
      I.npcs.push(n);
      V.sleepers.push(n);
      return n;
    });
    // Who does what: the man of the house may fight; somebody calls.
    const fight = live.length && V.h.man < 0.45 ? live.find((n) => n.data.sleeper === 0) : null;
    const armed = fight && V.h.man < 0.15;
    live.forEach((n, i) => {
      const p = n.ped;
      if (n === fight) {
        n.think = null;
        if (armed) {
          n.role = 'cashier'; n.state = 'armed'; n.shootCd = 1.2; n.giveT = 0;
          p.gunSound = 'shotgun'; p.h.setGun('long'); p.h.gun.visible = true; p.armedClerk = true;
          g.speech.say(p, 'Ne bouge plus ou je tire !', { force: true });
          g.hud.toast('Le propriétaire décroche son fusil de chasse !');
          g.audio.noiseBurst(0.08, 900, 0.2);
        } else {
          n.role = 'guard'; n.state = 'hostile';
          g.speech.say(p, pick(WOKE_MAN), { force: true });
          g.hud.toast('Le propriétaire saute du lit et fonce sur vous !');
        }
        return;
      }
      n.react = 'call';
      n.callT = 6 + i * 1.5;
      n.heldT = 0;
      n.hide = { x: B.ox + 6.2, z: B.oz + 16.6 - i * 0.8 };
      if (i === 0 || !fight) this.after(0.4 + i * 0.6, () => { if (!p.dead) g.speech.say(p, pick(WOKE_CALL), { force: true }); });
    });
    if (!live.length) return;
    if (!fight) g.hud.toast('Ils se réveillent ! Quelqu’un attrape son téléphone : un pistolet sur eux le fait lâcher, ou filez !');
  }

  // The owner on the phone got through.
  called(n) {
    const g = this.game, V = this.visit;
    n.called = true;
    if (!V || V.h.called) return;
    V.h.called = true;
    const door = V.shop.door;
    if (g.police.wanted < 2) g.police.setWanted(2, door.x, door.z);
    g.hud.toast('« Police ? On nous cambriole ! » La police arrive.');
  }

  // A gun on this ped (the cone of the camera, as the hold-ups).
  aimedAt(p) {
    const g = this.game, pl = g.player;
    if (!g.input.aiming() || pl.weapon === 'fists') return false;
    if (pl.aimTarget && pl.aimTarget.target === p) return true;
    const fwd = this._fwd || (this._fwd = new THREE.Vector3());
    g.camera.getWorldDirection(fwd);
    const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz), fl = Math.hypot(fwd.x, fwd.z) || 1;
    return d < 9 && (dx * fwd.x + dz * fwd.z) / (d * fl) > 0.95;
  }

  // The loot's spots and the light switch (once: the room is shared).
  ensureActs(B) {
    if (B.burgleActs) return;
    B.burgleActs = true;
    for (const sl of B.lootSlots) {
      const L = LOOT[sl.id];
      B.act({ x: sl.x, z: sl.z, r: 1.0, cond: () => this.visit && sl.mesh.visible, label: () => (this.carry ? `Les mains prises (${this.carry.name})` : `${L.label}${L.small ? '' : ' (à porter)'}`), act: (s) => this.take(s, sl) });
    }
    B.act({ x: -1.4, z: 0.9, r: 0.7, cond: () => !!this.visit, label: () => (this.visit && this.visit.lights ? 'Éteindre la lumière' : 'Allumer la lumière (ça réveille)'), act: (s) => this.switchLights(s) });
  }

  switchLights(I) {
    const g = this.game, V = this.visit, B = I.current.B;
    V.lights = !V.lights;
    I.placeLights(B, V.lights ? B.dayLights : B.nightLights);
    g.audio.click();
    if (V.lights) { this.noise += 25; g.hud.toast('La lumière filtre sous la porte de la chambre…'); }
  }

  take(I, sl) {
    const g = this.game, V = this.visit, L = LOOT[sl.id];
    if (!V || !sl.mesh.visible) return;
    if (this.carry) { g.hud.toast(`Les mains prises : déposez d’abord ${this.carry.name} dans un coffre, ou G pour le poser.`); g.audio.click(); return; }
    const h = V.h;
    I.doAction(`${L.label}…`, L.t, () => {
      if (!this.visit || this.visit.h !== h || !sl.mesh.visible) return;
      sl.mesh.visible = false;
      h.taken.add(sl.id);
      this.noise += (L.heavy ? 9 : L.small ? 2 : 5) / h.deep;
      const value = h.values[sl.id] || 0;
      if (L.cash) {
        g.addMoney(value); g.audio.cash();
        g.hud.toast(`Le portefeuille : ${formatMoney(value)} en liquide, une carte vitale, une photo de mariage.`);
      } else if (L.small) {
        this.bag.push({ id: sl.id, name: L.name, value });
        g.audio.pickup();
        g.hud.toast(`${cap(L.name)} dans le sac (${this.bag.length} objet${this.bag.length > 1 ? 's' : ''}).`);
      } else {
        this.setCarry({ id: sl.id, name: L.name, value, slot: sl });
        g.hud.toast(`${cap(L.name)} dans les bras. Au coffre d’une voiture (un utilitaire en prend huit) ; G pour le poser.`);
      }
    }, { anim: L.small ? 'work' : 'lift', sound: () => g.audio.noiseBurst(L.t * 0.6, L.small ? 2400 : 900, 0.03) });
  }

  // ---- Carrying ---------------------------------------------------------------
  // The real thing from the flat, held in both hands (a copy of the mesh).
  // (in the scene, set before his chest each frame by placeCarry: the
  // rig's torso is not where the realistic body's arms are)
  setCarry(item) {
    const g = this.game;
    if (this.carry && this.carry.mesh) this.carry.mesh.removeFromParent();
    this.carry = item;
    if (!item) return;
    const inner = this.holdMesh(item);
    const m = new THREE.Group();
    m.add(inner);
    item.mesh = m;
    g.scene.add(m);
    this.placeCarry();
  }

  placeCarry() {
    const C = this.carry, pl = this.game.player;
    if (!C || !C.mesh) return;
    const h = pl.h.root.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
    const y = (pl.h.root.position.y || 0) + (C.id === 'velo' ? 0.62 : 1.02);
    C.mesh.position.set(pl.x + fx * 0.1, y, pl.z + fz * 0.1);
    C.mesh.rotation.set(0, h, 0);
    C.mesh.visible = !pl.vehicle && !pl.dead;
  }

  holdMesh(item) {
    const sl = item.slot || this.game.interiors.burgleRoom.B.lootSlots.find((s) => s.id === item.id);
    const m = sl.mesh.clone();
    m.visible = true;
    // (the room's copy may be drawn by a batch, its own layers masked: this
    // one draws itself)
    m.traverse((o) => { o.layers.enableAll(); o.layers.set(0); o.userData.noBatch = true; o.visible = true; });
    m.position.set(0, 0, 0);
    m.rotation.set(0, item.id === 'velo' ? Math.PI / 2 : item.id === 'tableau' ? Math.PI : 0, 0);
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3());
    const at = item.id === 'velo' ? new THREE.Vector3(0.38, 0, 0.1) : new THREE.Vector3(0, 0, 0.32);
    m.position.copy(at).sub(c);
    m.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return m;
  }

  // The car whose boot he is behind.
  bootNear(pl) {
    const g = this.game;
    let best = null, bd = 1.7;
    for (const v of g.vehicles) {
      if (v.isBoat || v.dead || v.removed || v.def.bike || !CAP[v.type] || v.speed > 0.3 || (v.driver && v.driver !== 'player')) continue;
      const dx = v.x - pl.x, dz = v.z - pl.z;
      if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const d = dist(v.x - fx * (v.halfL + 0.5), v.z - fz * (v.halfL + 0.5), pl.x, pl.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  updateCarry(dt) {
    const g = this.game, pl = g.player, C = this.carry;
    this.placeCarry();
    if (pl.dead) return;
    if (pl.vehicle) { this.setDown(); return; }
    // (a gun out, a fight, the water: it goes down)
    if (g.input.aiming() || pl.swim || pl.rag) { this.setDown(); return; }
    this.loadTo = this.bootNear(pl);
    const v = this.loadTo;
    if (g.input.take('KeyG')) { this.setDown(); return; }
    if (!g.hud.helpLocked) {
      if (v) { const n = (v.burgle || []).length; g.hud.help(n >= CAP[v.type] ? `Le coffre est plein (${n} / ${CAP[v.type]}) · G : poser ${C.name}` : `E : charger ${C.name} (${n} / ${CAP[v.type]}) · G : le poser`); }
      else g.hud.help(`${cap(C.name)} dans les bras : au coffre d’une voiture · G : le poser`);
    }
    // At night in the street with a television in his arms: people wonder.
    if ((this.seenT -= dt) <= 0) {
      this.seenT = 1.5;
      if (g.police.wanted === 0 && this.night()) {
        for (const p of g.peds.list) {
          if (p.dead || p.removed || p.inVehicle || p.managed || p.ally) continue;
          const d = dist(p.x, p.z, pl.x, pl.z);
          if (d > (p.cop ? 18 : 11) || !g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) continue;
          if (rnd() < (p.cop ? 0.5 : 0.1)) {
            g.police.setWanted(1, pl.x, pl.z);
            if (p.cop) { g.speech.say(p, 'Eh, vous ! Elle est à vous, cette télé ?', { force: true }); g.hud.toast(`Des policiers trouvent louche ${C.name} à cette heure-ci.`); }
            else { g.speech.say(p, 'Allô, la police ? Un type sort d’un immeuble les bras chargés…', { force: true }); g.hud.toast('Un passant a appelé la police.'); }
          }
          break;
        }
      }
    }
  }

  // E behind the boot (player.js, on foot).
  wantsE() {
    return (this.carry && this.loadTo) || (!this.carry && this.dropTo);
  }

  use() {
    const g = this.game;
    if (this.carry && this.loadTo) {
      const v = this.loadTo, list = v.burgle || (v.burgle = []);
      if (list.length >= CAP[v.type]) { g.hud.toast(`Le coffre ${v.type === 'utilitaire' || v.type === 'fourgon' ? 'de la camionnette ' : ''}est plein. Chez Sami, au Garage Gerland.`); g.audio.fail(); return true; }
      const C = this.carry;
      list.push({ id: C.id, name: C.name, value: C.value });
      this.setCarry(null);
      if (g.audio.door) g.audio.door();
      g.audio.noiseBurst(0.2, 500, 0.12);
      g.hud.toast(`${cap(C.name)} dans le coffre (${list.length} / ${CAP[v.type]}). Sami, au Garage Gerland, rachète le tout.`);
      return true;
    }
    if (!this.carry && this.dropTo) {
      const d = this.dropTo;
      this.drops.splice(this.drops.indexOf(d), 1);
      d.mesh.removeFromParent();
      this.dropTo = null;
      this.setCarry(d.item);
      g.audio.pickup();
      return true;
    }
    return false;
  }

  // Set down where he stands (picked up again with E).
  setDown() {
    const g = this.game, pl = g.player, C = this.carry;
    if (!C) return;
    this.setCarry(null);
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    const m = this.holdMesh(C);
    const box = new THREE.Box3().setFromObject(m);
    m.position.set(pl.x + fx * 0.7, -box.min.y + m.position.y, pl.z + fz * 0.7);
    m.rotation.y = pl.heading;
    g.scene.add(m);
    this.drops.push({ x: m.position.x, z: m.position.z, item: { id: C.id, name: C.name, value: C.value, slot: C.slot }, mesh: m });
    if (this.drops.length > 8) { const d = this.drops.shift(); d.mesh.removeFromParent(); }
    g.audio.noiseBurst(0.15, 400, 0.1);
  }

  updateDrops() {
    const g = this.game, pl = g.player;
    this.dropTo = null;
    if (pl.vehicle || pl.dead) return;
    for (const d of this.drops) if (dist(d.x, d.z, pl.x, pl.z) < 1.4) { this.dropTo = d; break; }
    if (this.dropTo && !g.hud.helpLocked) g.hud.help(`E : reprendre ${this.dropTo.item.name}`);
  }

  // F at a car with his arms full (player.js).
  blocked() {
    this.game.hud.toast(`Les bras pris : ${this.carry.name} d’abord au coffre (E derrière la voiture), ou G pour le poser.`);
    this.game.audio.click();
  }

  // ---- Sami ----------------------------------------------------------------------
  // The rows of the Gerland garage's menu (pickups.js).
  fenceRows(v) {
    const g = this.game, rows = [];
    const boot = v && v.burgle ? v.burgle : [];
    const n = boot.length + this.bag.length;
    if (!n) return rows;
    const total = boot.reduce((s, b) => s + b.value, 0) + this.bag.reduce((s, b) => s + b.value, 0);
    rows.push({ label: `Écouler la marchandise (${n} objet${n > 1 ? 's' : ''} : ${[...boot, ...this.bag].slice(0, 3).map((b) => b.name).join(', ')}${n > 3 ? '…' : ''})`, price: -total, action: () => {
      if (g.police.wanted > 0 && g.police.seen) { g.hud.toast('Sami : « T’as les flics au cul ! Sème-les et reviens. »'); g.audio.fail(); return false; }
      if (v) v.burgle = null;
      this.bag = [];
      g.addMoney(total);
      g.audio.cash();
      g.stats.burgleCash = (g.stats.burgleCash || 0) + total;
      g.hud.toast(`Sami compte les billets : ${formatMoney(total)}. « Les tableaux, j’ai un Suisse. Le reste part en Pologne demain. »`);
      return true;
    } });
    return rows;
  }

  // ---- HUD: the noise gauge -------------------------------------------------------
  gauge(k) {
    if (k === null) { if (this.el) this.el.style.display = 'none'; return; }
    if (!this.el) {
      const el = document.createElement('div');
      el.id = 'burgle';
      el.innerHTML = '<div class="label">Bruit</div><div class="track"><div class="fill"></div></div><div class="hint"><kbd>C</kbd> marcher sans bruit</div>';
      document.getElementById('hud').appendChild(el);
      this.el = el;
      this.fill = el.querySelector('.fill');
      this.lbl = el.querySelector('.label');
    }
    this.el.style.display = 'block';
    const w = `${(k * 100).toFixed(1)}%`;
    if (this.fill.style.width !== w) this.fill.style.width = w;
    const t = k > 0.75 ? 'Bruit : ils remuent…' : k > 0.4 ? 'Bruit : un ronflement s’arrête…' : 'Bruit';
    if (this.lbl.textContent !== t) this.lbl.textContent = t;
    this.el.classList.toggle('hot', k > 0.75);
  }

  drawMinimap(dot, flash) {
    const g = this.game;
    if (!this.told) return;
    for (const d of this.drops) dot(d.x, d.z, 3.2, '#ffd54f', '#000');
    const v = g.player.lastVehicle;
    if (this.carry && v && !v.removed && !g.player.vehicle && CAP[v.type]) dot(v.x, v.z, 4, flash ? '#ffd54f' : '#ffffff', '#000');
    if (this.carriedCount() && !this.carry) { const p = g.world.pois.garage; if (p) dot(p.x, p.z, 4.2, '#ff9800', '#000'); }
  }
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
