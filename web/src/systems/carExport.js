// Sami's export orders, as in San Andreas' import/export board and
// Simeon's lists in GTA V: a client of his ships cars out of the port
// Édouard-Herriot in containers, and wants them to order.
//  - the order: three cars, a body and a colour each (« une berline
//    noire »), on his line and by SMS, good for two game days; any car of
//    that body and that colour will do, a parked one or one in the
//    traffic, but Sami has spotted one of each somewhere in town: a zone
//    on the minimap, the car itself once seen;
//  - how it stands: at the kerb, locked, alarmed (Y picks the lock in
//    silence, three pins; the elbow through the glass sets the alarm off
//    and costs on the price); watched over by two men of the Guillotière
//    who do not let it go; or fitted with a GPS tracker that wakes once it
//    is driven off and tells the police where it is, again and again,
//    until Peinture Express takes it out (Sami will not have it in his
//    yard);
//  - Sami: drive it into the Gerland garage, he pays by its state (the
//    body, the windows, the tyres); the whole list, a bonus. Repainted, it
//    is not the car ordered any more.

import { Ped } from './peds.js';
import { Vehicle } from '../entities/vehicle.js';
import { gearGroup } from '../entities/clothes.js';
import { T } from '../world/grid.js';
import { makeRng, dist, dampAngle, clamp, formatMoney, wrapAngle } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x5a31e7);
const pick = (a) => a[Math.floor(rnd() * a.length)];

// The colours the town's cars come in (entities/vehicle.js PAINTS), named
// as Sami says them: [masculine, feminine].
const COLOURS = [
  { hex: 0xb71c1c, m: 'rouge', f: 'rouge' }, { hex: 0x1565c0, m: 'bleu', f: 'bleue' },
  { hex: 0xeeeeee, m: 'blanc', f: 'blanche' }, { hex: 0x212121, m: 'noir', f: 'noire' },
  { hex: 0x9e9e9e, m: 'gris', f: 'grise' }, { hex: 0x2e7d32, m: 'vert', f: 'verte' },
  { hex: 0xf9a825, m: 'jaune', f: 'jaune' }, { hex: 0x6a1b9a, m: 'violet', f: 'violette' },
  { hex: 0x37474f, m: 'gris anthracite', f: 'gris anthracite' }, { hex: 0xd84315, m: 'orange', f: 'orange' },
  { hex: 0x0097a7, m: 'bleu canard', f: 'bleu canard' }, { hex: 0x5d4037, m: 'marron', f: 'marron' },
  { hex: 0xc0c0c0, m: 'gris argent', f: 'gris argent' }, { hex: 0x880e4f, m: 'bordeaux', f: 'bordeaux' },
];
// The bodies he takes, what his client pays for one in perfect state.
const BODIES = {
  citadine: { word: 'citadine', fem: true, base: 1100 },
  berline: { word: 'berline', fem: true, base: 1800 },
  utilitaire: { word: 'utilitaire', fem: false, base: 1500 },
  sportive: { word: 'sportive', fem: true, base: 4200 },
};
// How the car Sami spotted stands, and what it adds to the price.
const SITS = {
  rue: { k: 1, tip: 'garée, fermée, avec alarme' },
  garde: { k: 1.3, tip: 'surveillée par deux gars de la Guillotière' },
  traceur: { k: 1.4, tip: 'avec un traceur GPS sous le tableau de bord' },
};
const ORDER_H = 48; // (game hours an order is good for)
const NEXT_H = 3; // (game hours before the next list, once one is done)
const BONUS = 1500; // (the whole list)
const SPAWN_R = 230; // (the spotted car is put at its kerb within this of him)
const ZONE_R = 45; // (the zone shown on the minimap)
const SEEN_R = 32; // (spotted from this near, in sight)
const TRACK_AFTER = 15; // (seconds driven before the tracker wakes)
const PING = 7; // (seconds between two positions the tracker gives)
const GUARD_AV = ['Male_Adult_06', 'Male_Adult_09'];
const GUARD_OUTFIT = { hair: 0x111111, top: 0x1d1d22, bottom: 0x22252b, shoes: 0xe8e8e8, hat: null, hood: true, hairStyle: 'buzz', sleeves: 'long', legs: 'pants', jacket: 0x6e1616 };
const SKINS = [0xe0ac87, 0xc88664, 0x8d5a3b, 0xf1c9a5, 0x6b4430, 0xd8a080];
const WARN = ['Tu regardes quoi ? Elle est pas à vendre.', 'Circule. Y a rien à voir ici.', 'Elle te plaît, la caisse ? Continue ta route.'];
const FIGHT = ['Touche pas à la caisse !', 'Il tape la voiture du grand ! Allumez-le !', 'Oh ! C’est à nous, ça !'];

export function what(it) {
  const b = BODIES[it.type], c = COLOURS.find((q) => q.hex === it.hex);
  return `${b.fem ? 'une' : 'un'} ${b.word} ${c ? (b.fem ? c.f : c.m) : ''}`.trim();
}

// The guards' brain (CarExport.thinkGuard).
function guardBrain(p, dt) {
  const X = p.game.carExport;
  if (!X || !p.exg) { p.brain = null; return; }
  X.thinkGuard(p, dt);
}
// (downed.js, loot.js and Jo: a guard with his gun out is a gunman)
guardBrain.armed = (p) => !!(p.exg && p.alerted);

function walk(p, x, z, dt, sp) {
  const d = dist(p.x, p.z, x, z);
  if (d < 0.5) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = sp; p.anim = sp > 3 ? 'run' : 'walk';
  const want = Math.atan2(x - p.x, z - p.z);
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

export class CarExport {
  constructor(game) {
    this.game = game;
    this.told = false;
    this.tellT = 420;
    this.order = null; // { from (game hour), items: [{ type, hex, sit, value, done, cx, cz, street }] }
    this.nextAt = 0;
    this.cars = new Map(); // item → the spotted car (Vehicle) once put down
    this.guards = new Map(); // item → its two men
    this.pick = null;
    this.later = [];
    this.lastIn = null;
    this.placeT = 0;
    this.trackSaid = 0;
  }

  after(t, fn) { this.later.push({ at: this.game.time + t, fn }); }

  // Game hours since the calendar's origin (sky.date is the day).
  hours() {
    const s = this.game.sky, d = s.date;
    return (d ? Math.floor(d.getTime() / 864e5) : 0) * 24 + s.time;
  }

  // ---- Save --------------------------------------------------------------------
  store() {
    const o = this.order;
    return { told: this.told, nextAt: this.nextAt, order: o ? { from: o.from, bonus: !!o.bonus, items: o.items.map((it) => ({ type: it.type, hex: it.hex, sit: it.sit, value: it.value, done: !!it.done, cx: Math.round(it.cx), cz: Math.round(it.cz), street: it.street, gone: !!it.gone, unguarded: !!it.unguarded })) } : null };
  }

  load(d) {
    this.clearAll();
    this.told = !!(d && d.told);
    this.tellT = 420;
    this.nextAt = d && +d.nextAt || 0;
    const o = d && d.order;
    this.order = o && Array.isArray(o.items) && o.items.length ? {
      from: +o.from || 0, bonus: !!o.bonus,
      items: o.items.filter((it) => BODIES[it.type] && COLOURS.some((c) => c.hex === it.hex) && SITS[it.sit]).map((it) => ({ ...it, value: Math.max(0, Math.round(+it.value || 0)), seen: false })),
    } : null;
  }

  // Death, arrest: the lock in progress drops; the guards go home (the
  // cars stay where they are).
  reset() {
    if (this.pick) this.endPick();
    for (const [it, men] of this.guards) for (const p of men) this.release(p);
    this.guards.clear();
    this.later = [];
  }

  clearAll() {
    this.reset();
    for (const v of this.cars.values()) if (v && !v.removed && v !== this.game.player.vehicle) v.export = null;
    this.cars.clear();
    this.order = null;
  }

  ready() {
    const g = this.game, pl = g.player;
    return !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !(g.arrest && g.arrest.A);
  }

  // ---- The order -----------------------------------------------------------------
  // Three bodies, three colours, a car of each spotted somewhere in town
  // (a real building door, 250 m to 1.1 km from him, away from each other).
  makeOrder() {
    const g = this.game, pl = g.player, grid = g.grid;
    const types = ['sportive', ...['citadine', 'berline', 'utilitaire'].sort(() => rnd() - 0.5).slice(0, 2)];
    const doors = (g.world.entranceDoors || []).filter((d) => d.num);
    const items = [];
    let guarded = 0;
    for (const type of types) {
      const c = pick(COLOURS.filter((q) => !items.some((i) => i.hex === q.hex)));
      let sit = type === 'sportive' ? (rnd() < 0.6 ? 'traceur' : 'garde') : rnd() < 0.62 ? 'rue' : rnd() < 0.6 ? 'garde' : 'traceur';
      if (sit === 'garde' && guarded++) sit = 'rue';
      // (the zone: by a real door, along a street a car can stand in)
      let at = null;
      for (let k = 0; k < 300 && !at; k++) {
        const d = doors[Math.floor(rnd() * doors.length)];
        if (!d) break;
        const r = dist(d.x, d.z, pl.x, pl.z);
        if (r < (k < 200 ? 250 : 120) || r > 1100) continue;
        if (items.some((i) => dist(i.cx, i.cz, d.x, d.z) < 200)) continue;
        const q = this.kerb(d.x, d.z, 30);
        if (!q || !grid.reachable(d.x + d.nx * 2, d.z + d.nz * 2)) continue;
        at = { x: q.x, z: q.z };
      }
      if (!at) continue;
      const value = Math.round(BODIES[type].base * SITS[sit].k * rnd.range(0.88, 1.15) / 10) * 10;
      items.push({ type, hex: c.hex, sit, value, done: false, cx: at.x, cz: at.z, street: g.police.where(at.x, at.z), seen: false });
    }
    this.order = items.length ? { from: this.hours(), items, bonus: false } : null;
    if (!this.order) this.nextAt = this.hours() + 1; // (nowhere to send him: try again in an hour)
    return this.order;
  }

  // A kerb cell (the edge of a carriageway, where cars park) near x, z.
  kerb(x, z, r) {
    const grid = this.game.grid;
    return grid.findNearest(x, z, (t, ix, iz) => {
      if (t !== T.ROAD) return false;
      const de = grid.distEdge[iz * grid.w + ix];
      return de >= 1.2 && de <= 2.0 && (!grid.reach || grid.reach[iz * grid.w + ix] === 1);
    }, r);
  }

  sms(first) {
    const g = this.game, o = this.order, d = g.world.pois.garage;
    if (!o) return;
    const list = o.items.map((it) => `${what(it)} (${formatMoney(it.value)})`).join(', ');
    g.phone.text('Sami, Garage Gerland', `${first ? 'J’ai un client à l’export : des voitures en conteneur au port Édouard-Herriot, direction Casablanca. Il paie bien si elles arrivent propres. ' : 'Nouvelle commande pour le conteneur. '}Il me faut ${list}. N’importe laquelle fera l’affaire, mais j’en ai repéré une de chaque : regarde ton GPS. Ramène-les au garage sans une rayure, sans les flics, et pas de peinture : mon client les veut d’origine. T’as deux jours.`,
      d ? { label: 'Itinéraire vers la plus proche', act: () => this.routeNearest() } : null);
  }

  routeNearest() {
    const g = this.game, pl = g.player, o = this.order;
    if (!o) return;
    let best = null, bd = 1e9;
    for (const it of o.items) {
      if (it.done) continue;
      const v = this.cars.get(it), x = v && it.seen ? v.x : it.cx, z = v && it.seen ? v.z : it.cz;
      const d = dist(x, z, pl.x, pl.z);
      if (d < bd) { bd = d; best = { x, z, it }; }
    }
    if (best) g.phone.route(best, `${what(best.it)} (${best.it.seen ? 'repérée' : 'zone'})`);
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
      this.told = true;
      this.makeOrder();
      this.sms(true);
      return;
    }
    // (an order run out, or the next one due)
    const h = this.hours(), o = this.order;
    if ((!o && h >= this.nextAt) || (o && h - o.from > ORDER_H) || (o && o.items.every((it) => it.done) && h >= this.nextAt)) {
      if (this.ready() && !this.pick && !(pl.vehicle && pl.vehicle.export && !pl.vehicle.export.done && h - o.from <= ORDER_H)) {
        if (o && !o.items.every((it) => it.done)) g.hud.toast('Sami : « Le conteneur est parti sans tes voitures. Tant pis, j’ai une autre liste. »');
        this.clearAll();
        this.makeOrder();
        this.sms(false);
      }
      if (!this.order) return;
    }
    if (!this.order) return;
    if (this.pick) { this.updatePick(dt); return; }
    this.updateCars(dt);
    this.updateTracker(dt);
    if (g.interior) return;
    // In one of the cars on the list: where it goes.
    const v = pl.vehicle;
    if (v !== this.lastIn) {
      this.lastIn = v;
      const it = v && this.matches(v);
      if (it) {
        const d = g.world.pois.garage;
        g.hud.toast(`C’est ${what(it)} de la commande de Sami (${formatMoney(it.value)} en parfait état). Au Garage Gerland, sans casse et sans les flics.`);
        if (d && !g.hud.waypoint) g.phone.route(d, 'Garage Gerland');
        g.stats.exportTaken = (g.stats.exportTaken || 0) + (v.exportTaken ? 0 : 1); v.exportTaken = true;
      }
    }
    // On foot by a locked car of the list: Y for the lock.
    if (!pl.vehicle && !pl.dead && !pl.busy && !pl.boarding && !pl.swim && !(g.burglary && g.burglary.carry)) {
      const c = this.lockedNear();
      if (c) {
        if (!g.hud.helpLocked) g.hud.help(`Y : crocheter la serrure (sans bruit) · F : casser la vitre (alarme) — ${what(c.export)}`);
        if (g.input.hit('KeyY')) { g.input.pressed.delete('KeyY'); this.startPick(c); }
      }
    }
  }

  // The order's open line this car fills (body and colour), if any.
  matches(v) {
    const o = this.order;
    if (!o || !v || v.removed || v.dead || v.isBoat || v.personal || v.police || v.mission) return null; // (playerOwned: any car he has driven)
    if (v.export && !v.export.done && o.items.includes(v.export) && v.paint === v.export.hex) return v.export;
    return o.items.find((it) => !it.done && it.type === v.type && it.hex === v.paint) || null;
  }

  // The spotted cars: put at their kerb as he comes near, seen, lost.
  updateCars(dt) {
    const g = this.game, pl = g.player, o = this.order;
    this.placeT -= dt;
    for (const it of o.items) {
      if (it.done) continue;
      let v = this.cars.get(it);
      if (v && (v.removed || v.dead)) {
        if (v.dead && !it.gone) { it.gone = true; g.hud.toast(`Sami : « ${what(it)} que je t’avais repérée a cramé. Trouve-m’en une autre pareille en ville. »`); }
        if (v.removed) it.gone = true;
        this.cars.delete(it); v = null;
        for (const p of this.guards.get(it) || []) this.release(p);
        this.guards.delete(it);
      }
      if (it.gone) continue;
      const d = dist(pl.x, pl.z, it.cx, it.cz);
      if (!v && d < SPAWN_R && this.placeT <= 0 && !g.interior) {
        this.placeT = 1;
        v = this.place(it);
        if (v) this.cars.set(it, v);
      }
      if (!v) continue;
      // (the men by the car: back when he comes near again)
      if (it.sit === 'garde') {
        const men = this.guards.get(it);
        if (!men && !it.unguarded && d < SPAWN_R && v.parked && pl.vehicle !== v && !v.stolen) this.guards.set(it, this.spawnGuards(it, v));
        else if (men && dist(pl.x, pl.z, v.x, v.z) > 300) {
          // (both down: nobody guards it any more)
          if (men.every((p) => p.dead || p.downed || p.removed)) it.unguarded = true;
          for (const p of men) this.release(p, true);
          this.guards.delete(it);
        }
      }
      if (!it.seen) {
        const dv = dist(pl.x, pl.z, v.x, v.z);
        if (dv < SEEN_R && !g.interior && g.grid.lineOfSight(pl.x, pl.z, v.x, v.z)) {
          it.seen = true;
          g.audio.chime();
          g.hud.toast(`La voilà : ${what(it)}, ${SITS[it.sit].tip}.`);
        }
      }
      if (pl.vehicle === v && !v.stolen) v.stolen = true;
    }
  }

  // The spotted car at a kerb near its zone's middle, out of his sight.
  place(it) {
    const g = this.game, grid = g.grid, pl = g.player;
    for (let k = 0; k < 24; k++) {
      const r = 4 + k * 1.5, a = rnd() * Math.PI * 2;
      const q = this.kerb(it.cx + Math.sin(a) * r * (k ? 1 : 0), it.cz + Math.cos(a) * r * (k ? 1 : 0), 14);
      if (!q) continue;
      if (dist(q.x, q.z, it.cx, it.cz) > ZONE_R - 6) continue;
      const near = dist(q.x, q.z, pl.x, pl.z);
      if (near < (k < 14 ? 60 : 25) && grid.lineOfSight(pl.x, pl.z, q.x, q.z)) continue; // (out of his sight, unless he stands there)
      const gx = grid.distE(q.x + 1, q.z) - grid.distE(q.x - 1, q.z), gz = grid.distE(q.x, q.z + 1) - grid.distE(q.x, q.z - 1);
      const v = new Vehicle(it.type, q.x, q.z, Math.atan2(gz, -gx) + (rnd() < 0.5 ? 0 : Math.PI), it.hex);
      if (v.samplePoints().some((s) => grid.blocked(s.x, s.z))) continue;
      if (g.vehicles.some((o) => dist(o.x, o.z, q.x, q.z) < 6.5)) continue;
      v.parked = true; v.parkedT = g.time;
      v.export = it;
      v.doorLock = true; // (Y picks it; the elbow sets the alarm off)
      if (it.sit === 'traceur') v.tracker = { on: false, t: 0, ping: 0 };
      g.addVehicle(v);
      return v;
    }
    return null;
  }

  // The lock of a car on the list he stands by (its doors, not a bike's).
  lockedNear() {
    const g = this.game, pl = g.player;
    for (const v of this.cars.values()) {
      if (!v || v.removed || v.dead || !v.doorLock || v.driver || !v.doors || !v.doors.length) continue;
      if (dist(pl.x, pl.z, v.x, v.z) > v.halfL + 1.6) continue;
      const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
      const lat = Math.abs((pl.x - v.x) * rx + (pl.z - v.z) * rz);
      if (lat > v.halfW - 0.2 && lat < v.halfW + 1.3) return v;
    }
    return null;
  }

  // ---- The car's lock -------------------------------------------------------------
  startPick(v) {
    const g = this.game, pl = g.player;
    if (g.missions.active) { g.hud.toast('Pas pendant une mission.'); return; }
    let witness = null;
    for (const p of g.peds.list) {
      if (p.dead || p.removed || p.inVehicle || p.managed || p.ally || p.cop || p.exg) continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d < 13 && d > 0.5 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) { witness = p; break; }
    }
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const side = (pl.x - v.x) * rx + (pl.z - v.z) * rz >= 0 ? 1 : -1;
    const hard = v.type === 'sportive' ? 1 : 0;
    this.pick = { v, pin: 0, k: 0, fails: 0, hard, zone: this.pinZone(0, hard), witness, wT: witness ? 2.5 + rnd() * 3 : 0 };
    pl.busy = true; pl.busyAnim = 'work';
    pl.busyHeading = Math.atan2(-rx * side, -rz * side);
    g.audio.click();
    g.hud.toast(`Crochet et clé de tension dans la serrure de la portière. Trois goupilles${hard ? ', une serrure de sportive : ça va vite' : ''} : E au bon moment.`);
  }

  pinZone(i, hard) {
    const w = 0.15 - i * 0.025 - hard * 0.02, c = 0.45 + rnd() * 0.35;
    return [c - w / 2, c + w / 2];
  }

  updatePick(dt) {
    const g = this.game, P = this.pick, pl = g.player, v = P.v;
    if (pl.dead || pl.vehicle || g.interior || v.removed || v.dead || v.driver || dist(pl.x, pl.z, v.x, v.z) > v.halfL + 2.5) { this.endPick(); return; }
    if (P.witness && P.wT > 0 && (P.wT -= dt) <= 0) {
      const w = P.witness;
      if (!w.dead && !w.removed && rnd() < 0.5) {
        if (g.speech) g.speech.say(w, pick(['Eh ! C’est pas votre voiture, ça !', 'Je vous vois ! J’appelle la police !', 'Allô ? Un type force une voiture…']), { force: true });
        this.after(5, () => { if (!pl.dead && g.police.wanted < 1) { g.police.setWanted(1, v.x, v.z); g.hud.toast('Un passant a appelé la police : un homme force une voiture.'); } });
      }
    }
    P.k += dt * (0.8 + P.pin * 0.22 + P.hard * 0.18);
    g.hud.meter(`Serrure : goupille ${P.pin + 1} / 3`, P.k, P.zone);
    if (!(g.input.hit('KeyE') || P.k >= 1.08)) return;
    g.input.pressed.delete('KeyE'); // (spent on the pin, not on a door)
    const ok = P.k >= P.zone[0] && P.k <= P.zone[1];
    if (ok) {
      g.audio.tone(1900, 0.04, 0.05, 'square');
      P.pin++;
      if (P.pin >= 3) {
        this.endPick();
        v.doorLock = false; v.picked = true;
        g.stats.carLocksPicked = (g.stats.carLocksPicked || 0) + 1;
        g.audio.tone(640, 0.08, 0.06, 'square'); g.audio.tone(380, 0.1, 0.05, 'square', 0.09);
        g.hud.toast('Clac. La portière s’ouvre sans un bruit, les vitres intactes. F pour monter (il faudra trafiquer les fils).');
        return;
      }
    } else {
      P.fails++;
      g.audio.noiseBurst(0.14, 3200, 0.12, 0.8, 'highpass');
      if (P.fails >= 3) {
        this.endPick();
        v.noAlarm = false;
        g.startAlarm(v, 1, 25);
        g.peds.spectate(v.x, v.z, 30, 2, 5);
        g.hud.toast('Le crochet force une fois de trop : l’alarme hurle ! Cassez la vitre (F) ou filez.');
        return;
      }
      g.hud.toast(P.fails === 1 ? 'Ça racle… La goupille retombe.' : 'Encore raté. Le voyant de l’alarme clignote plus vite…');
    }
    P.k = 0;
    P.zone = this.pinZone(P.pin, P.hard);
  }

  endPick() {
    const pl = this.game.player;
    this.pick = null;
    pl.busy = false; pl.busyHeading = undefined;
    this.game.hud.meter(null);
  }

  // ---- The tracker ----------------------------------------------------------------
  // Driven off, it wakes: the police get the car's position every few
  // seconds (no search to slip out of) until it is taken out.
  updateTracker(dt) {
    const g = this.game, pl = g.player, P = g.police;
    for (const v of this.cars.values()) {
      const tr = v && v.tracker;
      if (!tr || v.removed || v.dead) continue;
      if (!tr.on) {
        if (pl.vehicle === v && v.speed > 2) tr.t += dt;
        if (tr.t < TRACK_AFTER) continue;
        tr.on = true; tr.ping = 0;
        g.audio.tone(2400, 0.06, 0.05, 'square'); g.audio.tone(2400, 0.06, 0.05, 'square', 0.25);
        g.hud.toast('Bip… bip… Un traceur GPS sous le tableau de bord ! La police sait où est la voiture. Peinture Express peut le démonter.');
        if (P.wanted < 2) P.setWanted(2, v.x, v.z);
        P.radio(`Véhicule volé signalé par son traceur : ${what(v.export || { type: v.type, hex: v.paint })}, ${P.where(v.x, v.z)}.`, 0);
        g.stats.exportTracked = (g.stats.exportTracked || 0) + 1;
        continue;
      }
      if ((tr.ping -= dt) > 0) continue;
      tr.ping = PING;
      // (sought again when he is in it; otherwise the car alone is found)
      if (P.wanted > 0) {
        P.lastSeen = { x: v.x, z: v.z }; P.evade = 0;
        if (!P.seen) P.radio(`Le traceur la situe ${P.where(v.x, v.z)}.`, 14);
      } else if (pl.vehicle === v && g.time - this.trackSaid > 25) {
        this.trackSaid = g.time;
        P.setWanted(2, v.x, v.z);
        P.radio(`Le traceur du véhicule volé a bougé : ${P.where(v.x, v.z)}.`, 0);
      }
    }
  }

  // Peinture Express (pickups.js): the row that takes it out.
  shopRows(v, pay) {
    if (!v || !v.tracker) return [];
    return [{ label: v.tracker.on ? 'Démonter le traceur GPS (la police perd la voiture)' : 'Chercher et démonter un traceur GPS', price: 300, action: pay(300, () => {
      const g = this.game;
      v.tracker = null;
      g.hud.toast('Le carrossier sort un petit boîtier noir de sous le tableau de bord et l’écrase au marteau. Plus de traceur.');
      if (g.police.wanted > 0 && !g.police.seen) g.police.setWanted(Math.max(0, g.police.wanted - 1));
    }) }];
  }

  // ---- Sami ----------------------------------------------------------------------
  // The state of a car as his client sees it (0..1), and why.
  state(v) {
    const hp = clamp(v.health / v.maxHealth, 0, 1);
    let panes = v.glassBroken ? 1 : 0;
    for (const d of v.doors || []) if (d.glassGone) panes++;
    const flat = v.flat || (v.flatW && v.flatW.some(Boolean));
    const k = (0.3 + 0.7 * Math.pow(hp, 1.5)) * Math.max(0.6, 1 - 0.08 * panes) * (flat ? 0.85 : 1);
    return { k, hp, panes, flat };
  }

  // The Gerland garage's rows (pickups.js), with the car he came in.
  deliverRows(v) {
    const g = this.game, it = this.matches(v);
    if (!it) return [];
    const s = this.state(v), price = Math.round(it.value * s.k / 10) * 10;
    const why = [`état ${Math.round(s.hp * 100)} %`];
    if (s.panes) why.push(`${s.panes} vitre${s.panes > 1 ? 's' : ''} cassée${s.panes > 1 ? 's' : ''}`);
    if (s.flat) why.push('pneu crevé');
    return [{ label: `Livrer la commande : ${what(it)} (${why.join(', ')})`, price: -price, action: () => {
      if (g.police.wanted > 0 && g.police.seen) { g.hud.toast('Sami : « T’as les flics au cul ! Pas devant chez moi. Sème-les et reviens. »'); g.audio.fail(); return false; }
      if (v.tracker && v.tracker.on) { g.hud.toast('Sami : « Elle bipe ! Y a un traceur dedans, tu veux m’amener les flics ? Passe chez Peinture Express d’abord. »'); g.audio.fail(); return false; }
      const pl = g.player;
      if (pl.vehicle === v) pl.exitVehicle(true);
      it.done = true;
      this.cars.delete(it);
      for (const p of this.guards.get(it) || []) this.release(p);
      this.guards.delete(it);
      g.removeVehicle(v);
      g.addMoney(price);
      g.audio.cash();
      g.stats.exported = (g.stats.exported || 0) + 1;
      g.stats.exportCash = (g.stats.exportCash || 0) + price;
      const o = this.order, left = o.items.filter((q) => !q.done);
      if (!left.length && !o.bonus) {
        o.bonus = true;
        this.nextAt = this.hours() + NEXT_H;
        this.after(2.5, () => { g.addMoney(BONUS); g.audio.cash(); g.hud.toast(`Sami : « La liste complète ! Mon client t’ajoute ${formatMoney(BONUS)}. Je t’envoie la prochaine dans quelques heures. »`); });
      }
      g.hud.toast(`Sami fait le tour ${what(it).replace(/^une? /, (m) => `d’${m}`)}, compte ${formatMoney(price)}. « ${s.k > 0.92 ? 'Nickel. Elle part dans le conteneur ce soir.' : s.k > 0.7 ? 'Quelques bosses. Mon client va râler, mais ça passe.' : 'T’as fait du stock-car avec ? Je la prends quand même, mais à ce prix-là.'} »${left.length ? ` Reste : ${left.map(what).join(', ')}.` : ''}`);
      return true;
    } }];
  }

  // Sami's line (phone.js, his call): the list.
  phoneRows(phone, say) {
    const g = this.game, pl = g.player, o = this.order;
    if (!this.told || !o) return;
    const left = o.items.filter((it) => !it.done);
    if (!left.length) { say('La liste est bouclée, le conteneur est plein. Je t’envoie la prochaine bientôt.'); return; }
    say(`Pour le conteneur, il me manque ${left.map(what).join(', ')}. N’importe laquelle de cette couleur, ou celles que j’ai repérées.`);
    const leftH = Math.max(1, Math.round(ORDER_H - (this.hours() - o.from)));
    for (const it of o.items) {
      if (it.done) { phone.row(`Commande : ${what(it)}`, 'Livrée', '✓', () => {}); continue; }
      const v = this.cars.get(it);
      const x = v && it.seen ? v.x : it.cx, z = v && it.seen ? v.z : it.cz;
      const sub = it.gone ? 'Celle repérée est perdue : une autre pareille en ville' : `${it.seen ? 'Repérée' : 'Zone'} : ${it.street}, ${Math.round(dist(pl.x, pl.z, x, z))} m · ${SITS[it.sit].tip} · ${leftH} h`;
      phone.row(`Commande : ${what(it)} (${formatMoney(it.value)})`, sub, it.gone ? '' : '➤', it.gone ? () => {} : () => { phone.route({ x, z }, what(it)); phone.close(); });
    }
  }

  // ---- The guards -------------------------------------------------------------------
  spawnGuards(it, v) {
    const g = this.game, grid = g.grid, men = [];
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    // (on the pavement side of the car)
    const side = grid.type(v.x + rx * 3, v.z + rz * 3) === T.ROAD ? -1 : 1;
    for (let i = 0; i < 2; i++) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), al = (i ? -1 : 1) * rnd.range(1, 3);
      const q = grid.landing(v.x + rx * side * (v.halfW + 1.6) + fx * al, v.z + rz * side * (v.halfW + 1.6) + fz * al, 6);
      if (!q) continue;
      const p = new Ped(g, q.x, q.z, { persistent: true, outfit: { skin: pick(SKINS), ...GUARD_OUTFIT, avatar: GUARD_AV[i % 2] } });
      p.h.setGear(gearGroup({ hat: 'casquette-rouge' }));
      p.brain = guardBrain; p.anim = 'idle';
      p.health = p.maxHealth = 95;
      p.heading = Math.atan2(v.x - q.x, v.z - q.z);
      p.exg = { it, v, post: { x: q.x, z: q.z }, st: 'loiter', wait: pick(['smoke', 'phone', 'idle']), waitT: rnd.range(4, 10), warn: 0, warnT: 0, shot: g.weapons.lastShotT ?? -99 };
      p.pockets = { cash: rnd.int(40, 200), wpn: 'pistol', rounds: rnd.int(6, 14), armor: 0, stock: 0, tickets: 0, heal: 0, knife: false, things: ['un trousseau de clés', 'un téléphone à clapet'] };
      g.peds.list.push(p);
      men.push(p);
    }
    return men;
  }

  release(p, remove) {
    if (!p || p.removed) return;
    if (p.dead) { p.brain = null; p.exg = null; return; }
    p.brain = null; p.exg = null; p.alerted = false;
    if (remove && !p.downed && !(dist(p.x, p.z, this.game.player.x, this.game.player.z) < 120 && this.game.grid.lineOfSight(p.x, p.z, this.game.player.x, this.game.player.z))) { p.remove(); return; }
    p.persistent = false;
    if (p.h.gun.visible) p.h.gun.visible = false;
    if (!p.downed) { p.state = 'flee'; p.timer = 8; p.threat = { x: this.game.player.x, z: this.game.player.z }; }
  }

  // Both men at once: one sees, the other hears him shout.
  alertAll(it, p) {
    const g = this.game;
    for (const q of this.guards.get(it) || []) {
      if (!q.exg || q.dead || q.exg.st === 'fight') continue;
      q.exg.st = 'fight'; q.alerted = true;
      q.h.setGun('pistol'); q.h.gun.visible = true; q.gunSound = 'pistol'; q.shootCd = rnd.range(0.4, 1.0);
    }
    if (p && !p.dead) g.speech.say(p, pick(FIGHT), { force: true });
    if (!g.stats.exportGuardsTold) { g.stats.exportGuardsTold = 1; this.after(2, () => g.hud.toast('Les gars de la Guillotière défendent la voiture.')); }
  }

  thinkGuard(p, dt) {
    const g = this.game, pl = g.player, E = p.exg, v = E.v;
    const d = dist(p.x, p.z, pl.x, pl.z), face = Math.atan2(pl.x - p.x, pl.z - p.z);
    const hurt = p.hurtBy; p.hurtBy = null;
    if (p.state === 'hands') p.state = 'wander';
    if (E.st === 'loiter') {
      if (dist(p.x, p.z, E.post.x, E.post.z) > 0.7) walk(p, E.post.x, E.post.z, dt, 1.2);
      else {
        p.speed = 0; p.anim = E.wait;
        p.heading = dampAngle(p.heading, Math.atan2(v.x - p.x, v.z - p.z) + (p.id % 2 ? 1.2 : -1.2), 1.5, dt);
        if ((E.waitT -= dt) <= 0) { E.waitT = rnd.range(6, 14); E.wait = pick(['smoke', 'phone', 'idle', 'idle']); }
      }
      const shot = g.weapons.lastShotT > E.shot && d < 40;
      E.shot = g.weapons.lastShotT ?? -99;
      const sees = d < 26 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
      const atCar = sees && ((pl.boarding && pl.boarding.v === v) || (this.pick && this.pick.v === v) || pl.vehicle === v);
      const pointed = !pl.vehicle && pl.weapon !== 'fists' && g.input.aiming() && d < 30 && Math.abs(wrapAngle(Math.atan2(p.x - pl.x, p.z - pl.z) - pl.heading)) < 0.22;
      if (hurt === 'player' || hurt === 'ally' || hurt === 'npc' || shot || atCar || pointed || (v.alarmT > 0 && d < 40) || (pl.vehicle === v && d < 60)) { this.alertAll(E.it, p); return; }
      // (too long by the car: a word)
      if (!pl.vehicle && !pl.dead && d < 6 && sees) {
        E.warnT += dt;
        p.heading = dampAngle(p.heading, face, 4, dt);
        if (E.warnT > 2.5 + E.warn * 6 && E.warn < 2) { g.speech.say(p, WARN[(p.id + E.warn) % WARN.length], { force: true }); E.warn++; }
      } else E.warnT = Math.max(0, E.warnT - dt * 0.5);
      return;
    }
    // The fight: at him, on foot or in the car, until he is far.
    if (pl.dead || d > 90) {
      // (he got away, or fell: back by the car, or home if it went)
      if (pl.dead || v.removed || pl.vehicle === v || !v.parked) { this.release(p); return; }
      E.st = 'loiter'; p.alerted = false; p.h.gun.visible = false; return;
    }
    const sees = g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
    if (!sees || d > 30) { p.cover = null; p.crouch = false; walk(p, pl.x, pl.z, dt, 4.4); }
    else {
      const cs = d < 6 || pl.vehicle ? null : g.cover.aiUpdate(p, dt, pl.x, pl.z);
      if (cs === 'move' || cs === 'duck') return;
      p.speed = 0; p.anim = 'aim';
      p.heading = dampAngle(p.heading, face, 10, dt);
    }
    if (sees && d < 42) {
      p.shootCd = (p.shootCd ?? 0.6) - dt;
      if (p.shootCd <= 0) {
        p.shootCd = rnd.range(0.6, 1.3);
        p.heading = face;
        const jo = g.partner && g.partner.drawFire(p, d);
        if (jo) { p.heading = Math.atan2(jo.x - p.x, jo.z - p.z); g.weapons.npcShoot(p, jo, 0.16); return; }
        g.weapons.npcShoot(p, pl, 0.15 * clamp(1.35 - d / 40, 0.3, 1.1));
      }
    }
  }

  // ---- Minimap --------------------------------------------------------------------
  drawMinimap(ctx, P, zoom, dot, flash) {
    const g = this.game, o = this.order;
    if (!this.told || !o) return;
    const pl = g.player;
    for (const it of o.items) {
      if (it.done || it.gone) continue;
      const v = this.cars.get(it);
      if (v && (it.seen || pl.vehicle === v)) { if (pl.vehicle !== v) dot(v.x, v.z, 4, flash ? '#ffb74d' : '#ff9800', '#000'); continue; }
      const [x, z] = P(it.cx, it.cz), [x2] = P(it.cx + ZONE_R, it.cz);
      const r = Math.max(6 * zoom, Math.abs(x2 - x));
      ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,152,0,0.16)'; ctx.fill();
      ctx.lineWidth = 2 * zoom; ctx.strokeStyle = 'rgba(255,152,0,0.75)'; ctx.stroke();
    }
    if (pl.vehicle && this.matches(pl.vehicle)) { const p = g.world.pois.garage; if (p) dot(p.x, p.z, 4.4, flash ? '#ffffff' : '#ff9800', '#000'); }
    for (const men of this.guards.values()) for (const p of men) if (p.alerted && !p.dead && !p.removed && !p.downed) dot(p.x, p.z, 2.6, '#ff3030', null);
  }
}
