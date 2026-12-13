// Street deals: the stolen pralines sold box by box, hand to hand, as
// Jason does his deals in GTA 6. Lulu pays the trade price at the
// counter; buyers who got the number from her text now and then (or when
// he asks Lulu for one): so many boxes at so much each, somewhere in the
// city, within so many minutes. The GPS leads there, the buyer waits,
// smoking or on the phone, waves when he sees him coming, and E hands the
// boxes over for the notes. Better money than Lulu, and risks of its own:
//  - a policeman watching the street sees the box change hands;
//  - the buyer is the BAC in plain clothes (the tell: too polite, and a
//    price too good to be true), with a colleague by a doorway: once the
//    box is in his hand, the badge and the gun, « Police ! »;
//  - the buyer brought a friend, and both pull guns: give them the boxes
//    and some cash (E, or wait), or fight it out; a robber shot down has
//    the boxes in his pockets (loot.js).
// Jo, walking with him, has an eye for it and says so.
//
// Ped fields: p.dealRole ('buyer' | 'mate').

import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { makeRng, dist, dampAngle, clamp, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xdea150);

const NAMES = ['Kader', 'Mme Vial', 'Bastien', 'Le Tonton', 'Inès', 'Yanis', 'Sandrine', 'Monsieur Paul', 'Rémi', 'Le Chef', 'Nadia', 'Momo'];
const DEAL_T = 2.3; // the hand-to-hand, start to end
const PASS_T = 1.0; // (when the box changes hands)
const STICKUP_T = 7; // (doing nothing that long under the gun: robbed)

const hellos = ['Hé ! Par ici.', 'C’est moi. Approche.', 'Psst. Là.', 'T’es Nicolito ? Viens.'];
const thanks = ['Parfait. On se reparle.', 'Merci. Pas un mot, hein.', 'Nickel. Ma mère va être ravie.', 'Ça, c’est du Pralus. Ciao.'];

function dealBrain(p, dt) {
  const D = p.game.deals, J = D && D.job;
  if (!J || (J.buyer !== p && J.mate !== p)) { D && D.release(p, false); return; }
  D.think(p, dt);
}
// (a robber shot down fights on from the ground once the guns are out: downed.js)
dealBrain.armed = (p) => !!p.alerted;

export class Deals {
  constructor(game) {
    this.game = game;
    this.job = null;
    this.offerT = 90; // (the first text, once he has boxes)
    this.recent = []; // times of the last deals (the more, the likelier the BAC)
    this.told = false; // (Lulu's word about it, once)
  }

  reset() {
    if (this.job) this.drop(this.job);
    this.job = null;
    this.offerT = 90;
  }

  get active() { return !!this.job && this.job.st === 'deal'; }

  // Nobody texts him in the middle of a job, a chase or indoors.
  ready() {
    const g = this.game, pl = g.player;
    return g.stock.count > 0 && !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !pl.cuffs && !(g.arrest && g.arrest.A);
  }

  // Lulu, on the phone: a buyer found on request.
  request() {
    const g = this.game;
    if (this.job && this.job.st !== 'offer') { g.hud.toast('Lulu : « T’as déjà un client qui t’attend. »'); return; }
    if (!g.stock.count) { g.hud.toast('Lulu : « Avec quoi ? T’as pas une boîte sur toi. »'); return; }
    this.job = null;
    this.offerT = rnd.range(6, 14);
    g.hud.toast('Lulu : « Je passe deux coups de fil. Quelqu’un va t’écrire. »');
  }

  update(dt) {
    const g = this.game;
    if (this.job) { this.updateJob(this.job, dt); return; }
    if (!this.ready()) return;
    if ((this.offerT -= dt) > 0) return;
    if (!this.told) {
      this.told = true;
      g.phone.text('Lulu', 'J’ai filé ton numéro à deux ou trois clients. Tu vends au détail si tu veux, ça paie mieux que moi. Mais méfie-toi de ceux qui paient trop bien et qui te vouvoient : la BAC aime les pralines aussi.');
      this.offerT = 12;
      return;
    }
    this.offer();
  }

  // ---- The text ------------------------------------------------------------
  offer() {
    const g = this.game, pl = g.player, st = g.stock;
    const spot = this.pickSpot();
    if (!spot) { this.offerT = 30; return; }
    const now = g.time;
    this.recent = this.recent.filter((t) => now - t < 900);
    const jo = g.partner && g.partner.active && g.partner.st === 'with';
    const sting = Math.min(0.3, 0.1 + 0.06 * this.recent.length), rip = jo ? 0.06 : 0.13;
    const r = rnd(), kind = r < sting ? 'sting' : r < sting + rip ? 'rip' : 'clean';
    const n = Math.max(1, Math.min(st.count, rnd.int(1, 2 + Math.min(4, Math.floor((g.stats.dealsDone || 0) / 2))), 8));
    const base = st.price().each;
    const mult = kind === 'sting' ? rnd.range(2.0, 2.5) : kind === 'rip' ? rnd.range(1.5, 1.9) : rnd.range(1.3, 1.7);
    const each = Math.round(base * mult);
    const name = rnd.pick(NAMES);
    const d = dist(pl.x, pl.z, spot.x, spot.z);
    const mins = Math.ceil((90 + d / 2) / 60);
    const s = n > 1 ? 's' : '';
    const body = kind === 'sting'
      ? rnd.pick([
        `Bonjour. Un ami m’a dit que vous aviez des pralines Pralus. Je vous prends ${n} boîte${s} à ${each} € pièce, sans discuter. Rendez-vous ${spot.where} ?`,
        `Bonsoir monsieur. ${n} boîte${s} de Pralus, ${each} € l’unité, c’est correct pour vous ? Je vous attends ${spot.where}.`,
      ])
      : kind === 'rip'
        ? rnd.pick([
          `Yo. ${n} boîte${s}, ${each} € la boîte. ${cap(spot.where)}, dans ${mins} minutes. Viens seul.`,
          `C’est ${name}. Il m’en faut ${n}, ${each} € pièce. ${cap(spot.where)}. Viens seul, hein.`,
        ])
        : rnd.pick([
          `Salut, c’est ${name}, de la part de Lulu. Il me faut ${n} boîte${s} de Pralus, ${each} € pièce. ${cap(spot.where)}, dans les ${mins} minutes ?`,
          `${name} ici. T’as encore des pralines roses ? J’en prends ${n} à ${each} €. Je suis ${spot.where}, je bouge pas.`,
          `Coucou, ${name}. Repas de famille ce soir, il me faut ${n} boîte${s} de Pralus. ${each} € la boîte, ça te va ? ${cap(spot.where)}.`,
        ]);
    const J = { st: 'offer', kind, n, each, name, spot, expire: now + 90, t: 0, buyer: null, mate: null, told: {} };
    this.job = J;
    g.phone.text(name, body, { label: `Accepter : ${n} boîte${s} pour ${formatMoney(n * each)}`, act: () => this.accept(J) });
  }

  // A meeting place 140-360 m off: a pavement or a square the player can
  // walk to, with a street name, away from the commissariat.
  pickSpot() {
    const g = this.game, pl = g.player, grid = g.grid, cop = g.world.pois && g.world.pois.commissariat;
    for (let k = 0; k < 40; k++) {
      const a = rnd() * Math.PI * 2, r = rnd.range(140, 360);
      const L = grid.landing(pl.x + Math.sin(a) * r, pl.z + Math.cos(a) * r, 12);
      if (!L || !grid.reachable(L.x, L.z) || grid.type(L.x, L.z) === T.ROAD) continue;
      if (dist(L.x, L.z, pl.x, pl.z) < 100) continue;
      if (cop && dist(L.x, L.z, cop.x, cop.z) < 120) continue;
      const name = g.world.zoneName(L.x, L.z);
      if (!name || /Rhône|Saône|Presqu/.test(name)) continue;
      return { x: L.x, z: L.z, where: g.police.where(L.x, L.z) };
    }
    return null;
  }

  accept(J) {
    const g = this.game, pl = g.player;
    if (this.job !== J || J.st !== 'offer' || g.time > J.expire) { g.hud.toast(`${J.name} : « Trop tard, j’ai trouvé ailleurs. »`); return; }
    if (!this.ready()) { g.hud.toast('Pas maintenant.'); return; }
    J.n = Math.min(J.n, g.stock.count);
    J.st = 'go';
    J.deadline = g.time + 90 + dist(pl.x, pl.z, J.spot.x, J.spot.z) / 2;
    g.phone.route(J.spot, `${J.name}, ${J.spot.where}`);
    g.audio.chime();
  }

  // ---- The job ---------------------------------------------------------------
  updateJob(J, dt) {
    const g = this.game, pl = g.player;
    if (J.st !== 'deal') J.t += dt; // (the hand-to-hand keeps its own clock: updatePlayer)
    if (J.st === 'offer') {
      if (g.time > J.expire || !this.ready()) { this.job = null; this.offerT = rnd.range(200, 320); }
      return;
    }
    const b = J.buyer, m = J.mate;
    if (J.st === 'go' || J.st === 'meet') {
      if (g.missions.active) { this.cancel(J, `${J.name} : « Laisse tomber, je trouve ailleurs. »`); return; }
      if (g.police.wanted > 0) { this.cancel(J, `${J.name} : « Y a des flics partout. On annule, me rappelle pas. »`, true); return; }
      if (g.time > J.deadline) { this.cancel(J, `${J.name} : « J’ai pas que ça à faire. Oublie-moi. »`, true); return; }
      if (b && (b.dead || b.removed)) { this.cancel(J, null); return; }
      const dS = dist(pl.x, pl.z, J.spot.x, J.spot.z);
      if (!b && dS < 120 && !g.interior) this.spawn(J);
      if (!g.interior) {
        g.hud.objective(`Vente : ${J.n} boîte${J.n > 1 ? 's' : ''} à ${J.name}, ${J.spot.where}`);
        g.hud.timer(J.deadline - g.time);
      }
      // Jo smells a rat.
      const P = g.partner;
      if (J.kind !== 'clean' && !J.told.jo && b && P && P.active && P.st === 'with' && !P.p.inVehicle && dist(b.x, b.z, pl.x, pl.z) < 26 && g.grid.lineOfSight(P.p.x, P.p.z, b.x, b.z)) {
        J.told.jo = true;
        if (rnd() < 0.7) g.speech.say(P.p, J.kind === 'sting' ? rnd.pick(['Ton client, là… il a une tête de flic.', 'Il est trop propre, ce type. Méfie-toi.']) : rnd.pick(['Le mec derrière, il est avec lui. Fais gaffe.', 'Ils sont deux. Ça sent l’embrouille.']), { force: true });
      }
      return;
    }
    if (J.st === 'stickup') { this.updateStickup(J, dt); return; }
    if (J.st === 'fight') {
      const up = [b, m].filter((p) => p && !p.dead && !p.removed && !p.downed);
      if (!up.length || (g.time - J.fightAt > 25 && up.every((p) => dist(p.x, p.z, pl.x, pl.z) > 60))) this.finish(J);
      return;
    }
    if (J.st === 'leave') {
      const gone = [b, m].every((p) => !p || p.dead || p.removed || p.brain !== dealBrain);
      if (gone || J.t > 60) this.finish(J);
    }
  }

  // The buyer at the spot (and his friend, or his colleague, a few steps off).
  spawn(J) {
    const g = this.game, pl = g.player, s = J.spot;
    const face = Math.atan2(pl.x - s.x, pl.z - s.z);
    const b = this.make(s.x, s.z, J.kind === 'sting' ? { ...randomOutfit(), hat: null, shopping: null, handbag: null, bag: null, jacket: 0x2c3038, legs: 'pants', sleeves: 'long' } : randomOutfit());
    b.dealRole = 'buyer'; b.speaker = J.name; b.heading = b.vh = face;
    b.waitAnim = rnd.pick(['phone', 'smoke', 'idle']);
    J.buyer = b;
    if (J.kind !== 'clean') {
      // The other one: by a doorway 8-13 m off, half turned away.
      for (let k = 0; k < 16; k++) {
        const a = rnd() * Math.PI * 2, r = rnd.range(8, 13);
        const L = g.grid.landing(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r, 6);
        if (!L || !g.grid.reachable(L.x, L.z) || dist(L.x, L.z, s.x, s.z) < 6) continue;
        const o = J.kind === 'rip' ? { ...randomOutfit(), female: false, hood: true, shopping: null, handbag: null, legs: 'pants' } : { ...randomOutfit(), shopping: null, handbag: null, legs: 'pants' };
        const m = this.make(L.x, L.z, o);
        m.dealRole = 'mate'; m.heading = m.vh = face + rnd.range(0.8, 1.6);
        m.waitAnim = J.kind === 'sting' ? 'phone' : 'smoke';
        J.mate = m;
        break;
      }
    }
    if (J.kind === 'rip') for (const p of [b, J.mate]) if (p) { p.health = 90; p.maxHealth = 90; }
  }

  make(x, z, outfit) {
    const g = this.game;
    const p = new Ped(g, x, z, { persistent: true, outfit });
    p.brain = dealBrain; p.anim = 'idle';
    g.peds.list.push(p);
    return p;
  }

  // ---- Their brains ----------------------------------------------------------
  think(p, dt) {
    const g = this.game, J = this.job, pl = g.player;
    p.speed = 0; p.anim = 'idle';
    const d = dist(p.x, p.z, pl.x, pl.z), face = Math.atan2(pl.x - p.x, pl.z - p.z);
    // A gun on them, a blow, a shot: the game is up, whatever it was.
    const threat = p.state === 'hands' || p.hurtBy || (J.st !== 'fight' && J.st !== 'leave' && g.weapons.lastShotT > (J.shotRef ?? (J.shotRef = g.weapons.lastShotT ?? -99)) && d < 40);
    if (threat && J.st !== 'fight' && J.st !== 'deal') {
      p.state = 'idle'; p.hurtBy = null;
      if (J.kind === 'sting') { this.reveal(J); return; }
      if (J.kind === 'rip') { this.fight(J); return; }
      if (J.st === 'leave') p.dealRun = true;
      else { this.spooked(J, p); return; }
    }
    if (p.state === 'hands') p.state = 'idle';
    if (J.st === 'go' || J.st === 'meet') {
      if (p.dealRole === 'buyer') {
        if (d < 16 && !J.told.hello && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) {
          J.told.hello = true; J.st = 'meet'; J.waveT = 1.3;
          g.speech.say(p, rnd.pick(hellos), { force: true });
        }
        if (J.waveT > 0) { J.waveT -= dt; p.anim = 'hail'; }
        else p.anim = d < 9 ? 'idle' : p.waitAnim;
        if (d < 22) p.heading = dampAngle(p.heading, face, 4, dt);
        if (d < 12 && pl.vehicle && !J.told.car) { J.told.car = true; g.speech.say(p, 'Descends de la voiture, je fais pas ça par la fenêtre.', { force: true }); }
        // (kept on his spot: a push, a bump)
        if (dist(p.x, p.z, J.spot.x, J.spot.z) > 1.5 && d > 4) this.walk(p, J.spot.x, J.spot.z, dt, 1.4);
      } else {
        p.anim = p.waitAnim;
        // (the friend keeps an eye on him; the colleague pretends not to)
        if (J.kind === 'rip' && d < 20) p.heading = dampAngle(p.heading, face, 2, dt);
      }
      return;
    }
    if (J.st === 'deal') { p.heading = dampAngle(p.heading, face, 8, dt); p.anim = p === J.buyer ? J.buyerAnim || 'idle' : p.waitAnim; return; }
    if (J.st === 'stickup') {
      // Guns on him: the buyer at arm's length, his friend closing in on the side.
      p.anim = 'aim'; p.h.gun.visible = true;
      p.heading = dampAngle(p.heading, face, 10, dt);
      if (p.dealRole === 'mate' && d > 3.2) this.walk(p, pl.x + Math.sin(J.side) * 2.4, pl.z + Math.cos(J.side) * 2.4, dt, 3.2);
      return;
    }
    if (J.st === 'fight') { this.gunfight(p, dt, d, face); return; }
    if (J.st === 'leave') {
      // Off, away from him, at a walk (a run with stolen goods or spooked).
      const ax = p.x - pl.x, az = p.z - pl.z, l = Math.hypot(ax, az) || 1;
      this.walk(p, p.x + ax / l * 20, p.z + az / l * 20, dt, p.dealRun ? 5.2 : 1.5);
      if (p.dealRun && p.h.gun.visible && d > 12) p.h.gun.visible = false;
      if (l > 35 && !this.seen(p.x, p.z)) this.release(p, true);
    }
  }

  walk(p, x, z, dt, speed) {
    p.speed = speed; p.anim = speed > 3 ? 'run' : 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(x - p.x, z - p.z), true, 1.4), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  }

  // Shooting it out (the gunman of missions.js, cut down).
  gunfight(p, dt, d, face) {
    const g = this.game, pl = g.player;
    if (pl.dead) return;
    const los = d < 60 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
    p.h.gun.visible = true;
    if (!los || d > 26) {
      p.cover = null; p.crouch = false;
      this.walk(p, pl.x, pl.z, dt, 4.4);
    } else {
      const cs = d < 5 ? null : g.cover.aiUpdate(p, dt, pl.x, pl.z);
      if (cs === 'move' || cs === 'duck') return;
      p.anim = 'aim';
      p.heading = dampAngle(p.heading, face, 10, dt);
      if (!cs && p.suppT > 0.7) { p.anim = 'cover'; p.shootCd = Math.max(p.shootCd || 0, 0.3); }
    }
    if (los && d < 40) {
      p.shootCd = (p.shootCd ?? 0.5) - dt;
      if (p.shootCd <= 0) {
        p.shootCd = rnd.range(0.55, 1.2);
        p.heading = face;
        const jo = g.partner && g.partner.drawFire(p, d);
        if (jo) { p.heading = Math.atan2(jo.x - p.x, jo.z - p.z); g.weapons.npcShoot(p, jo, 0.16); }
        else g.weapons.npcShoot(p, pl, 0.16 * clamp(1.35 - d / 40, 0.3, 1.1));
      }
    }
  }

  // ---- The player's side -----------------------------------------------------
  // What E does near the buyer (player.js asks each frame): null, or the help.
  prompt(pl) {
    const J = this.job;
    if (!J || pl.vehicle || pl.dead) return null;
    if (J.st === 'stickup') return dist(pl.x, pl.z, J.buyer.x, J.buyer.z) < 4 ? `E : leur donner ${J.n > 1 ? `les ${J.n} boîtes` : 'la boîte'} et ton fric` : null;
    if (J.st !== 'meet' && J.st !== 'go') return null;
    const b = J.buyer;
    if (!b || b.dead || b.removed || dist(pl.x, pl.z, b.x, b.z) > 2.2) return null;
    if (this.game.stock.count < 1) return null;
    const n = Math.min(J.n, this.game.stock.count);
    return `E : vendre ${n} boîte${n > 1 ? 's' : ''} à ${J.name} (${formatMoney(n * J.each)})`;
  }

  use() {
    const J = this.job;
    if (!J) return false;
    if (J.st === 'stickup') { this.robbed(J); return true; }
    return this.start();
  }

  start() {
    const g = this.game, J = this.job, pl = g.player;
    J.n = Math.min(J.n, g.stock.count);
    if (J.n < 1) return false;
    J.st = 'deal'; J.t = 0; J.passed = false; J.buyerAnim = 'idle';
    g.hud.objective(null); g.hud.timer(null);
    if (g.hud.waypoint && dist(g.hud.waypoint.x, g.hud.waypoint.z, J.spot.x, J.spot.z) < 30) { g.hud.waypoint = null; g.hud.wpRoute = null; }
    pl.speed = 0; pl.vx = pl.vz = 0;
    // (a policeman in sight, in uniform: the hand-to-hand is seen)
    J.copSaw = this.copWatching(pl.x, pl.z);
    return true;
  }

  copWatching(x, z) {
    const g = this.game, grid = g.grid;
    for (const c of g.peds.list) {
      if (!c.cop || c.dead || c.removed || c.downed || c.brain === dealBrain) continue;
      const d = dist(c.x, c.z, x, z);
      if (d < 24 && grid.lineOfSight(c.x, c.z, x, z)) return c;
    }
    for (const v of g.police.units) if (!v.dead && !v.removed && v.driver && dist(v.x, v.z, x, z) < 30 && grid.lineOfSight(v.x, v.z, x, z)) return v;
    return null;
  }

  // The hand-to-hand, played by player.js while active.
  updatePlayer(dt) {
    const g = this.game, J = this.job, pl = g.player, b = J.buyer;
    if (!b || b.dead || b.removed || b.rag || b.fly || pl.rag || pl.vehicle) { this.endDeal(J); return false; }
    J.t += dt;
    pl.speed = 0; pl.vx = pl.vz = 0;
    // Face to face, an arm's length apart (he steps in).
    const d = dist(pl.x, pl.z, b.x, b.z) || 0.01;
    pl.heading = dampAngle(pl.heading, Math.atan2(b.x - pl.x, b.z - pl.z), 10, dt);
    if (d > 1.0 && J.t < 0.45) { const k = Math.min(1, (d - 1.0) * dt * 6 / d); b.x += (pl.x - b.x) * k; b.z += (pl.z - b.z) * k; b.moved = true; }
    const t = J.t;
    let anim = 'idle';
    if (t < 0.35) { anim = 'idle'; J.buyerAnim = 'idle'; }
    else if (t < 1.2) {
      // The box out of his jacket, held out; the buyer reaches for it.
      anim = 'give'; pl.h.pkg = !J.passed; J.buyerAnim = 'give'; b.h.pkg = J.passed;
      if (!J.passed && t > 0.6 && J.kind === 'rip') { this.stickup(J); return false; }
      if (!J.passed && t > PASS_T) {
        J.passed = true; pl.h.pkg = false; b.h.pkg = true;
        g.audio.tone(320, 0.05, 0.03, 'triangle');
        if (J.kind === 'sting') { g.stock.add(-J.n); this.reveal(J); return false; }
      }
    } else if (t < 1.85) {
      // The box gone under his coat, the notes counted into the hand.
      b.h.pkg = false; J.buyerAnim = 'give'; anim = 'give';
      if (!J.paid && t > 1.5) { J.paid = true; g.audio.cash(); }
    } else { anim = 'pocket'; J.buyerAnim = 'idle'; }
    pl.h.animate(dt, 0, anim);
    if (t >= DEAL_T) this.sold(J);
    return true;
  }

  endDeal(J) {
    const pl = this.game.player;
    pl.h.pkg = false;
    if (J.buyer) J.buyer.h.pkg = false;
    if (J.st === 'deal') J.st = 'meet';
  }

  sold(J) {
    const g = this.game, pl = g.player, b = J.buyer;
    this.endDeal(J);
    const total = J.n * J.each;
    g.stock.add(-J.n);
    g.stock.sold += J.n;
    g.addMoney(total);
    g.stats.dealsDone = (g.stats.dealsDone || 0) + 1;
    g.stats.boxesSold = (g.stats.boxesSold || 0) + J.n;
    this.recent.push(g.time);
    g.hud.toast(`Vendu : ${J.n} boîte${J.n > 1 ? 's' : ''} à ${formatMoney(J.each)}, ${formatMoney(total)} en liquide (Lulu en aurait donné ${formatMoney(J.n * g.stock.price().each)}).${g.stock.count ? ` Il vous en reste ${g.stock.count}.` : ''}`);
    g.speech.say(b, rnd.pick(thanks), { force: true });
    g.events.emit('deal', J);
    g.persist && g.persist();
    J.st = 'leave'; J.t = 0;
    this.offerT = rnd.range(150, 280);
    // Seen by a policeman in uniform: the box was evidence enough.
    if (J.copSaw && !J.copSaw.dead && !J.copSaw.removed) {
      g.hud.toast('Un policier a vu l’échange !');
      if (J.copSaw.cop) g.speech.say(J.copSaw, rnd.pick(['Hé, vous deux ! Qu’est-ce que vous vous passez, là ?', 'Bougez pas ! Contrôle !']), { force: true });
      g.police.setWanted(Math.max(1, g.police.wanted), pl.x, pl.z);
      g.police.lastCrime = 'deal';
      b.dealRun = true;
    }
  }

  // ---- The BAC ---------------------------------------------------------------
  reveal(J) {
    const g = this.game, pl = g.player, Pol = g.police;
    this.endDeal(J);
    g.hud.objective(null); g.hud.timer(null);
    for (const c of [J.buyer, J.mate]) {
      if (!c || c.dead || c.removed) continue;
      c.brain = null; c.persistent = false; c.speaker = null; c.dealRole = null;
      c.cop = true; c.bac = true;
      c.health = Math.max(c.health, 120); c.maxHealth = 120;
      c.h.setGun('pistol'); c.h.gun.visible = true; c.gunSound = 'pistol';
      c.state = 'chase'; c.unit = null; c.leaving = false;
      if (Pol.cops.indexOf(c) < 0) Pol.cops.push(c);
    }
    if (J.buyer && !J.buyer.dead) g.speech.say(J.buyer, rnd.pick(['Police ! Tu bouges plus, c’est fini !', 'BAC ! Les mains en l’air, doucement !', 'Police ! T’es cuit, mon grand.']), { force: true });
    Pol.setWanted(Math.max(1, Pol.wanted), pl.x, pl.z);
    Pol.lastCrime = 'deal';
    Pol.radio(`Flagrant délit de recel ${J.spot.where}, collègues de la BAC en intervention`, 0);
    g.hud.toast(J.passed ? `C’était la BAC ! ${J.n} boîte${J.n > 1 ? 's' : ''} saisie${J.n > 1 ? 's' : ''}. Fuyez, ou X maintenu : se rendre.` : 'C’était la BAC ! Fuyez, ou X maintenu : se rendre.');
    const P = g.partner;
    if (P && P.active && P.st === 'with') g.speech.say(P.p, rnd.pick(['Des keufs ! Je te l’avais dit !', 'Merde, la BAC ! On se casse !']), { force: true });
    this.job = null;
    this.offerT = rnd.range(300, 420);
  }

  // ---- The rip-off -------------------------------------------------------------
  stickup(J) {
    const g = this.game, pl = g.player, b = J.buyer;
    this.endDeal(J);
    J.st = 'stickup'; J.t = 0;
    J.side = Math.atan2(pl.x - b.x, pl.z - b.z) + Math.PI / 2 * (rnd() < 0.5 ? 1 : -1);
    J.shotRef = g.weapons.lastShotT ?? -99;
    for (const p of [b, J.mate]) {
      if (!p || p.dead || p.removed) continue;
      p.h.setGun('pistol'); p.h.gun.visible = true; p.gunSound = 'pistol';
    }
    g.speech.say(b, rnd.pick(['Doucement, l’artiste. Les boîtes, et ton fric avec.', 'Bouge pas. Tu donnes tout et tu repars sur tes deux jambes.', 'Surprise. Les pralines, le portefeuille, et pas de bêtise.']), { force: true });
    g.hud.toast('Une arnaque ! E : leur donner les boîtes et l’argent · ou sortez une arme (risqué).');
    const P = g.partner;
    if (P && P.active && P.st === 'with') g.speech.say(P.p, rnd.pick(['Range ça, toi. Range ça tout de suite.', 'Nicolito… je l’ai en joue. Tu dis, je tire.']), { force: true });
  }

  updateStickup(J, dt) {
    const g = this.game, pl = g.player, b = J.buyer;
    if (!b || b.dead || b.removed) { this.fight(J); return; }
    const d = dist(pl.x, pl.z, b.x, b.z);
    // A weapon out (aimed, fired, swung), or off at a run: they shoot.
    const armed = g.input.aiming() && pl.weapon !== 'fists';
    if (armed || pl.punchT > 0 || g.weapons.lastShotT > J.shotRef || (d > 8 && pl.speed > 3) || pl.vehicle) { this.fight(J); return; }
    if (J.t > STICKUP_T) this.robbed(J);
  }

  robbed(J) {
    const g = this.game, pl = g.player;
    const take = Math.min(J.n, g.stock.count);
    const cash = Math.min(400, Math.round(Math.max(0, g.money) * 0.3));
    g.stock.add(-take);
    if (cash > 0) g.addMoney(-cash);
    g.hud.toast(`Ils repartent avec ${take} boîte${take > 1 ? 's' : ''}${cash ? ` et ${formatMoney(cash)}` : ''}. Rattrapez-les : c’est dans leurs poches.`);
    g.speech.say(J.buyer, rnd.pick(['Merci, mon pote. Bonne soirée.', 'Voilà. C’était pas compliqué.', 'Lulu te passe le bonjour. Je rigole.']), { force: true });
    // (the loot is in their pockets: shot down and searched, it comes back)
    const L = (p, share) => {
      const n = Math.round(take * share);
      return { cash: Math.round(cash * share) + rnd.int(10, 60), wpn: 'pistol', rounds: rnd.int(6, 14), armor: 0, stock: n, tickets: 0, heal: 0, knife: false, things: n ? [`${n} boîte${n > 1 ? 's' : ''} de pralines Pralus`] : [] };
    };
    const two = J.mate && !J.mate.dead && !J.mate.removed;
    if (J.buyer) J.buyer.pockets = L(J.buyer, two ? 0.5 : 1);
    if (two) { const k = take - J.buyer.pockets.stock; J.mate.pockets = L(J.mate, 0.5); J.mate.pockets.stock = k; J.mate.pockets.things = k ? [`${k} boîte${k > 1 ? 's' : ''} de pralines Pralus`] : []; }
    for (const p of [J.buyer, J.mate]) if (p && !p.dead) { p.dealRun = true; p.alerted = false; }
    J.st = 'leave'; J.t = 0;
    this.offerT = rnd.range(200, 320);
  }

  fight(J) {
    const g = this.game;
    this.endDeal(J);
    J.st = 'fight'; J.fightAt = g.time;
    for (const p of [J.buyer, J.mate]) {
      if (!p || p.dead || p.removed) continue;
      p.alerted = true; p.dealRun = false;
      p.h.setGun('pistol'); p.h.gun.visible = true; p.gunSound = 'pistol';
      p.shootCd = rnd.range(0.5, 1.0);
    }
    if (J.buyer && !J.buyer.dead) g.speech.say(J.buyer, rnd.pick(['Tu l’auras voulu !', 'Fume-le !', 'T’es mort !']), { force: true });
    this.offerT = rnd.range(240, 360);
  }

  // A clean buyer spooked (a gun on him, a blow): off at a run, no deal.
  spooked(J, p) {
    const g = this.game;
    g.speech.say(p, rnd.pick(['Wow, wow ! T’es malade ?!', 'Garde tes pralines, psychopathe !', 'Je me casse !']), { force: true });
    for (const q of [J.buyer, J.mate]) if (q && !q.dead && !q.removed) this.release(q, false, true);
    g.hud.objective(null); g.hud.timer(null);
    g.hud.toast(`${J.name} a pris peur : pas de vente.`);
    this.job = null;
    this.offerT = rnd.range(200, 320);
  }

  cancel(J, text, leave = false) {
    const g = this.game;
    if (text) g.phone.text(J.name, text.replace(/^[^«]*« /, '').replace(/ »$/, ''));
    g.hud.objective(null); g.hud.timer(null);
    if (g.hud.waypoint && dist(g.hud.waypoint.x, g.hud.waypoint.z, J.spot.x, J.spot.z) < 30) { g.hud.waypoint = null; g.hud.wpRoute = null; }
    if (leave && J.buyer) { J.st = 'leave'; J.t = 0; this.offerT = rnd.range(200, 320); return; }
    this.drop(J);
    this.job = null;
    this.offerT = rnd.range(200, 320);
  }

  finish(J) {
    for (const p of [J.buyer, J.mate]) if (p && !p.dead && !p.removed && p.brain === dealBrain) this.release(p, true);
    if (this.job === J) this.job = null;
  }

  // Back into the crowd (or gone, out of sight).
  release(p, remove, flee = false) {
    if (!p || p.removed) return;
    p.brain = null; p.dealRole = null; p.speaker = null; p.h.pkg = false;
    if (!p.dead && remove && !this.seen(p.x, p.z)) { p.remove(); return; }
    p.persistent = false;
    if (p.h.gun.visible && !p.cop) p.h.gun.visible = false;
    if (!p.dead) {
      p.state = flee ? 'flee' : 'wander'; p.timer = flee ? 10 : 4;
      if (flee) p.threat = { x: this.game.player.x, z: this.game.player.z };
    }
  }

  drop(J) {
    const g = this.game;
    g.player.h.pkg = false;
    for (const p of [J.buyer, J.mate]) if (p && !p.removed && p.brain === dealBrain) { if (p.dead) p.brain = null; else this.release(p, true); }
    if (J.st !== 'offer') g.hud.objective(null); g.hud.timer(null);
  }

  seen(x, z) {
    const g = this.game, c = g.camera.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    if (d < 5) return true;
    if (d > 150) return false;
    const fx = -Math.sin(g.cam.yaw), fz = -Math.cos(g.cam.yaw);
    if (dx * fx + dz * fz < 0.4 * d) return false;
    return g.grid.lineOfSight(c.x, c.z, x, z);
  }
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
