// Street encounters: now and then, not far from the player, a thief
// snatches a passer-by's bag and runs. Catch him (a punch, a tackle at a
// sprint, a car) and he drops it; bring the bag back to its owner for a
// reward, or keep what is inside. Ignore it and he gets away.

import { dist, rand, dampAngle } from '../util.js';

function thiefBrain(p, dt) {
  const g = p.game, ev = p.ev, pl = g.player;
  if (!ev || ev.thief !== p) { p.brain = null; return; }
  p.anim = 'walk';
  const v = ev.victim;
  if (ev.phase === 'approach') {
    if (!v || v.removed || v.dead || v.inVehicle) { g.encounters.end(); return; }
    const d = dist(p.x, p.z, v.x, v.z);
    p.speed = d > 4 ? 2.4 : 1.8;
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(v.x - p.x, v.z - p.z), true, 1.5), 8, dt);
    p.move(dt, true);
    if (d < 1.1 || (ev.t += dt) > 25) g.encounters.snatch();
    return;
  }
  // Running off with it, away from the player.
  const dp = dist(p.x, p.z, pl.x, pl.z);
  // A sprinting player running into him: tackled.
  if (dp < 0.9 && !pl.vehicle && pl.speed > 5 && !p.fly && !p.rag) {
    const l = dp || 1;
    p.fly = { vx: (p.x - pl.x) / l * 3.5 + pl.vx * 0.5, vz: (p.z - pl.z) / l * 3.5 + pl.vz * 0.5, vy: 0.4, spin: 2 };
    g.audio.punch();
  }
  ev.runT += dt;
  p.speed = ev.runT < 25 ? 5.6 : 4.6; // (he tires)
  p.anim = 'run';
  const away = Math.atan2(p.x - pl.x, p.z - pl.z);
  p.heading = dampAngle(p.heading, p.steerFree(away, true, 2.5), 6, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1.2, true);
}

export class Encounters {
  constructor(game) {
    this.game = game;
    this.t = rand.range(50, 100);
    this.ev = null;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (!this.ev) {
      if ((this.t -= dt) > 0) return;
      this.t = rand.range(90, 180);
      if (g.interior || g.police.wanted > 0 || (g.missions && g.missions.active) || pl.dead || (pl.vehicle && pl.vehicle.speed > 8)) return;
      this.start();
      return;
    }
    const ev = this.ev, th = ev.thief, v = ev.victim;
    ev.age += dt;
    if (ev.phase === 'run') {
      // Down (punched, tackled, run over, shot): the bag falls.
      if (!ev.bag && (th.dead || th.rag || th.fly || th.stunT > 0 || th.health < ev.hp0)) this.drop();
      else if (!ev.bag && dist(th.x, th.z, pl.x, pl.z) > 110) {
        g.hud.toast('Le voleur s’est échappé.');
        this.end();
        return;
      }
    }
    if (ev.carrying) {
      if (v && !v.removed && !v.dead && dist(v.x, v.z, pl.x, pl.z) < 2.4 && !pl.vehicle) {
        g.addMoney(ev.reward); g.audio.cash();
        if (g.speech) g.speech.say(v, 'thanks', { force: true });
        g.hud.toast(`Sac rendu : ${ev.reward} € de récompense.`);
        g.stats.goodDeeds = (g.stats.goodDeeds || 0) + 1;
        this.end();
      } else if (!v || v.removed || v.dead || dist(v.x, v.z, pl.x, pl.z) > 150 || ev.age > ev.keepAt) {
        g.addMoney(ev.cash); g.audio.cash();
        g.hud.toast(`Vous gardez le contenu du sac : ${ev.cash} €.`);
        this.end();
      } else if (!g.hud.helpLocked) g.hud.help('Rapportez le sac à sa propriétaire (point vert sur la carte), ou gardez-le');
    } else if (ev.bag && !ev.bag.active && !ev.carrying) {
      // (the bag lay there too long)
      this.end();
    }
    if (ev.age > 240) this.end();
  }

  start() {
    const g = this.game, pl = g.player;
    const c = [];
    for (const p of g.peds.list) {
      if (p.dead || p.cop || p.persistent || p.brain || p.inVehicle || p.jogger || p.rag || p.state !== 'wander') continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d > 18 && d < 50 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) c.push(p);
    }
    if (!c.length) return;
    const v = rand.pick(c);
    // The thief comes up from behind her.
    const bh = (v.vh ?? v.heading) + Math.PI;
    let x = v.x + Math.sin(bh) * 7, z = v.z + Math.cos(bh) * 7;
    if (g.grid.blocked(x, z)) {
      const f = g.grid.findNearest(x, z, (t) => t === 0, 5);
      if (!f) return;
      x = f.x; z = f.z;
    }
    const P = v.constructor;
    const th = new P(g, x, z);
    th.heading = th.vh = Math.atan2(v.x - x, v.z - z);
    th.persistent = true; th.criminal = true; th.brain = thiefBrain;
    g.peds.list.push(th);
    this.ev = th.ev = { thief: th, victim: v, phase: 'approach', t: 0, age: 0, runT: 0, bag: null, carrying: false, hp0: th.health, reward: rand.int(60, 150), cash: rand.int(40, 120), keepAt: 0 };
  }

  snatch() {
    const g = this.game, ev = this.ev, v = ev.victim, th = ev.thief;
    ev.phase = 'run';
    if (v && !v.removed && !v.dead) {
      v.releaseActivity && v.releaseActivity();
      v.state = 'idle'; v.robbed = true;
      v.heading = Math.atan2(th.x - v.x, th.z - v.z);
      if (g.speech) g.speech.say(v, 'snatched', { force: true });
      if (v.h && v.h.flinch) v.h.flinch(Math.sin(v.heading), Math.cos(v.heading), 0.6, 'chest', v.heading);
    }
    g.audio.tone(900, 0.25, 0.06, 'triangle', 0, -300);
    g.hud.toast('Vol à l’arraché ! Rattrapez le voleur (point rouge sur la carte).');
  }

  drop() {
    const g = this.game, ev = this.ev, th = ev.thief;
    ev.bag = g.pickups.spawn('bag', th.x, th.z, { ttl: 90 });
    if (g.speech && !th.dead) g.speech.say(th, 'caught', { force: true });
    // Without it he just runs.
    th.brain = null; th.persistent = false;
    if (!th.dead) { th.state = 'flee'; th.threat = { x: g.player.x, z: g.player.z }; th.timer = 12; }
  }

  // The bag picked up (pickups.js).
  gotBag() {
    const ev = this.ev;
    if (!ev) return;
    ev.carrying = true; ev.keepAt = ev.age + 90;
    this.game.hud.toast('Sac récupéré. Rapportez-le à sa propriétaire, ou gardez-le.');
  }

  end() {
    const ev = this.ev;
    if (!ev) return;
    const th = ev.thief, v = ev.victim;
    if (th && th.brain === thiefBrain) { th.brain = null; th.persistent = false; if (!th.dead) { th.state = 'flee'; th.threat = { x: th.x, z: th.z }; th.timer = 5; } }
    if (th) th.ev = null;
    if (v && v.robbed && !v.dead && v.state === 'idle') { v.state = 'wander'; v.robbed = false; }
    if (ev.bag && ev.bag.active) this.game.pickups.remove(ev.bag);
    this.ev = null;
  }

  drawMinimap(dot, flash) {
    const ev = this.ev;
    if (!ev) return;
    if (ev.phase === 'run' && !ev.bag && !ev.thief.dead) dot(ev.thief.x, ev.thief.z, 4, flash ? '#ff3030' : '#ffffff', '#000');
    if (ev.bag && ev.bag.active) dot(ev.bag.x, ev.bag.z, 4, '#ffd34d', '#000');
    if (ev.carrying && ev.victim && !ev.victim.removed) dot(ev.victim.x, ev.victim.z, 4.5, '#3fd16a', '#000');
  }
}
