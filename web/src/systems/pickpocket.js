// Pickpocketing: walk up behind a passer-by (standing or strolling) and E
// slips a hand into their pocket. It takes a couple of seconds, glued
// behind them at their pace. Someone on the phone or chatting feels
// nothing much; someone standing still, alone, sooner turns round. Other
// people looking his way may spot it and shout. Caught: the victim yells
// « Au voleur ! », bold men turn on him, the rest run and someone calls the
// police. Done: a wallet (fat after a cash machine), sometimes empty; and
// some victims pat their pockets a little later and cry out.

import { CALM } from './peds.js';
import { rageBrain } from './roadRage.js';
import { dist, rand, dampAngle, wrapAngle } from '../util.js';

const OK_STATES = new Set(['wander', 'idle', 'chat', 'phone', 'smoke', 'window', 'watch', 'film', 'shelter', 'atm']);
const TAKE = 1.9; // seconds of fishing

export class Pickpocket {
  constructor(game) {
    this.game = game;
    this.active = null; // { p, t, seenT }
    this.later = []; // victims who will notice: { p, t }
  }

  reset() { this.active = null; this.later.length = 0; }

  // Someone within reach, seen from behind (from the 0.25 s scan).
  candidate() {
    const g = this.game, pl = g.player;
    if (pl.vehicle || pl.dead || pl.rag || g.interior || pl.swim || pl.weapon !== 'fists' || pl.speed > 3.5) return null;
    let best = null, bd = 1.25;
    for (const p of g.peds.list) {
      if (p.dead || p.removed || p.cop || p.inVehicle || p.persistent || p.brain || p.managed || p.rag || p.fly || p.getup || p.picked) continue;
      if (!OK_STATES.has(p.state) || p.speed > 2 || p.jogger) continue; // (not a jogger)
      const dx = pl.x - p.x, dz = pl.z - p.z;
      if (Math.abs(dx) > 1.5 || Math.abs(dz) > 1.5) continue;
      const d = Math.hypot(dx, dz);
      if (d > bd || d < 0.2) continue;
      // (behind them: more than 110° off where they face)
      const off = Math.abs(wrapAngle(Math.atan2(dx, dz) - p.heading));
      if (off < 1.9) continue;
      bd = d; best = p;
    }
    return best;
  }

  start(p) {
    const g = this.game, pl = g.player;
    this.active = { p, t: 0, seenT: 0.5 };
    pl.speed = 0; pl.vx = pl.vz = 0;
    p.pickBy = pl;
  }

  stop() {
    const a = this.active;
    if (a && a.p) a.p.pickBy = null;
    this.active = null;
  }

  // Player side, each frame while at it (from player.updateOnFoot).
  updatePlayer(dt) {
    const g = this.game, pl = g.player, input = g.input, a = this.active, p = a.p;
    if (p.removed || p.dead || p.rag || p.fly || p.inVehicle || pl.rag || pl.dead || pl.vehicle || input.aiming() || input.hit('KeyE') || !OK_STATES.has(p.state) || p.speed > 2.6) {
      // (they turned round for another reason, or he gave up)
      const turned = !p.removed && !p.dead && !p.rag && !p.fly && !OK_STATES.has(p.state) && !CALM.has(p.state);
      this.stop();
      if (turned) this.caught(p, false);
      return;
    }
    // Glued behind, at their pace.
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const tx = p.x - fx * 0.6, tz = p.z - fz * 0.6;
    const k = Math.min(1, dt * 8);
    const nx = pl.x + (tx - pl.x) * k, nz = pl.z + (tz - pl.z) * k;
    if (g.grid.walkable(nx, nz)) { pl.x = nx; pl.z = nz; }
    if (dist(pl.x, pl.z, p.x, p.z) > 1.6) { this.stop(); return; }
    pl.heading = dampAngle(pl.heading, Math.atan2(p.x - pl.x, p.z - pl.z), 10, dt);
    const moving = p.speed > 0.3;
    pl.speed = moving ? p.speed : 0; pl.vx = pl.vz = 0;
    a.t += dt;
    // Does the victim feel it?
    let risk = 0.2;
    if (!moving) risk *= 1.6;
    if (p.state === 'phone' || p.state === 'chat' || p.state === 'film' || p.state === 'atm' || p.partner) risk *= 0.45;
    if (g.sky && g.sky.night) risk *= 0.85;
    if (rand() < risk * dt) { this.stop(); this.caught(p, false); return; }
    // Or someone else sees it.
    if ((a.seenT -= dt) <= 0) {
      a.seenT = 0.5;
      for (const o of g.peds.list) {
        if (o === p || o.dead || o.inVehicle || o.rag || o.fly || !CALM.has(o.state)) continue;
        const dx = pl.x - o.x, dz = pl.z - o.z;
        if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
        const d = Math.hypot(dx, dz);
        if (d > 8 || d < 0.3) continue;
        if ((Math.sin(o.heading) * dx + Math.cos(o.heading) * dz) / d < 0.5) continue;
        if (rand() > (o.cop ? 0.35 : 0.07)) continue;
        if (!g.grid.lineOfSight(o.x, o.z, pl.x, pl.z)) continue;
        this.stop();
        if (g.speech) g.speech.say(o, o.cop ? 'pickCop' : 'pickWitness', { force: true });
        this.caught(p, true, o);
        return;
      }
    }
    if (!g.hud.helpLocked) {
      const n = Math.round(Math.min(1, a.t / TAKE) * 8);
      g.hud.help('Faire les poches  ' + '▮'.repeat(n) + '▯'.repeat(8 - n) + '  (E : arrêter)');
    }
    if (a.t >= TAKE) { this.stop(); this.success(p); return; }
    pl.h.gun.visible = false;
    pl.h.animate(dt, pl.speed, 'pocket');
    pl.h.root.position.set(pl.x, pl.y || 0, pl.z);
    return true;
  }

  success(p) {
    const g = this.game, pl = g.player;
    p.picked = true;
    const rich = p.cashT > 0 || p.state === 'atm';
    const empty = !rich && rand() < 0.2;
    const n = empty ? 0 : rich ? rand.int(80, 240) : rand.int(10, 85);
    if (n) { g.money += n; g.audio.cash(); g.hud.toast(`Portefeuille : +${n} €`); }
    else g.hud.toast('Un portefeuille vide… juste une carte de fidélité.');
    p.cashT = 0;
    g.stats.pickpockets = (g.stats.pickpockets || 0) + 1;
    // (some will notice a little later)
    if (rand() < 0.4) this.later.push({ p, t: rand.range(10, 35) });
    pl.speed = 0;
  }

  caught(p, byOther, who = null) {
    const g = this.game, pl = g.player;
    p.picked = true;
    p.releaseActivity();
    if (p.state === 'sit' && p.seatAX !== undefined) { p.x = p.seatAX; p.z = p.seatAZ; }
    const female = !!(p.outfit && p.outfit.female);
    if (g.speech) g.speech.say(p, 'pickCaught', { force: true, gap: byOther ? 0.8 : 0 });
    const l = dist(p.x, p.z, pl.x, pl.z) || 1;
    p.h.flinch((pl.x - p.x) / l, (pl.z - p.z) / l, 0.4, 'chest', p.vh ?? p.heading);
    if (!female && p.bold && p.health > 40 && rand() < 0.6) {
      p.brain = rageBrain; p.rageT = 0; p.rageCd = 0.8;
    } else {
      p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(4, 7);
    }
    g.hud.toast(byOther && who && who.cop ? 'Pris la main dans le sac par un policier !' : 'Repéré ! « Au voleur ! »');
    g.police.crime(who && who.cop ? 2 : 1, pl.x, pl.z, 'theft');
  }

  update(dt) {
    if (!this.later.length) return;
    const g = this.game, pl = g.player;
    for (let i = this.later.length - 1; i >= 0; i--) {
      const L = this.later[i];
      if ((L.t -= dt) > 0) continue;
      this.later.splice(i, 1);
      const p = L.p;
      if (p.removed || p.dead || p.inVehicle || p.brain || !CALM.has(p.state)) continue;
      if (dist(p.x, p.z, pl.x, pl.z) > 60) continue;
      if (g.speech) g.speech.say(p, 'pickLater', { cd: 3 });
      p.releaseActivity();
      p.state = 'watch'; p.timer = rand.range(2, 4); p.speed = 0; p.faceP = null;
    }
  }
}
