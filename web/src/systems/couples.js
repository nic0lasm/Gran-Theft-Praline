// Couples in the street (made by PedSystem.spawnGroup): hand in hand, a
// kiss now and then (peds.js). Here: the player barging between them lets
// go of the hands; and when one of them falls (shot, run over, stabbed),
// the other one comes back, drops to their knees by them, calls the SAMU,
// weeps, stays until the medics take over, and may go for whoever did it.
import { rand, dist, dampAngle } from '../util.js';
import { rageBrain } from './roadRage.js';

export class Couples {
  constructor(game) {
    this.game = game;
    this.pairs = [];
    this.pending = [];
    this.pruneT = 0;
    const hit = (p) => this.fell(p);
    game.events.on('pedDied', hit);
    game.events.on('pedWounded', hit);
  }

  add(a, b) { this.pairs.push({ a, b, F: b }); }

  reset() {
    for (const P of this.pairs) for (const p of [P.a, P.b]) if (p.grief) endGrief(p, false);
    this.pairs = []; this.pending = [];
  }

  // One of a couple down: the other comes back to them in a moment.
  fell(p) {
    const s = p.couple;
    if (!s || s.removed || s.dead || s.wounded || s.cop || s.persistent || s.inVehicle || s.grief || s.hostage) return;
    if (s.brain && s.brain !== rageBrain) return;
    if (dist(s.x, s.z, p.x, p.z) > 40 || this.game.interior) return;
    if (this.pending.some((q) => q.s === s)) return;
    this.pending.push({ s, b: p, t: rand.range(0.9, 2.0), wait: 0 });
  }

  update(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const q = this.pending[i], s = q.s, b = q.b;
      if ((q.t -= dt) > 0) continue;
      if (s.removed || s.dead || s.wounded || b.removed || s.inVehicle || s.hostage || s.state === 'hands') { this.pending.splice(i, 1); continue; }
      // (still on the ground themselves, or getting up: a moment more)
      if (s.rag || s.fly || s.getup || s.wrestT > 0) { if ((q.wait += dt) > 8) this.pending.splice(i, 1); continue; }
      this.pending.splice(i, 1);
      startGrief(g, s, b);
    }
    if ((this.pruneT -= dt) <= 0) {
      this.pruneT = 1;
      for (let i = this.pairs.length - 1; i >= 0; i--) {
        const P = this.pairs[i];
        if ((P.a.removed || P.a.dead) && (P.b.removed || P.b.dead) && !P.a.grief && !P.b.grief) this.pairs.splice(i, 1);
      }
    }
    // Barging between two people holding hands: they let go.
    if (pl.vehicle || pl.dead || pl.speed < 0.6) return;
    for (const P of this.pairs) {
      const F = P.F, L = F.leader;
      if (!F.coupleHold || F.state !== 'follow' || !L || L.couple !== F) continue;
      const mx = (F.x + L.x) / 2, mz = (F.z + L.z) / 2;
      if (Math.abs(mx - pl.x) > 0.6 || Math.abs(mz - pl.z) > 0.6 || dist(mx, mz, pl.x, pl.z) > 0.42) continue;
      F.splitT = g.time + rand.range(3, 5);
      F.coupleHold = false;
      if (g.speech) g.speech.say(rand() < 0.5 ? F : L, 'coupleSplit', { cd: 6 });
    }
  }
}

function startGrief(g, s, b) {
  s.releaseActivity();
  s.brain = griefBrain; s.persistent = true; s.wasLeader = !!s.followers;
  s.state = 'grief';
  s.grief = { b, phase: 'run', t: 0, cryT: rand.range(1.5, 3), shakeT: rand.range(2, 4), callT: rand.range(3, 5), accused: false, hp: s.health };
  if (g.speech) g.speech.say(s, 'coupleNo', { cd: 1, force: true });
}

function endGrief(p, flee) {
  const g = p.game, pl = g.player;
  p.brain = null; p.persistent = false; p.grief = null; p.leader = null;
  p.anim = 'walk';
  if (flee) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(6, 10); }
  else { p.state = 'wander'; p.timer = rand.range(4, 9); p.walkSpeed = rand.range(0.8, 1.0); }
}

function griefBrain(p, dt) {
  const g = p.game, G = p.grief, b = G.b, pl = g.player, R = g.rescue;
  G.t += dt;
  const dp = dist(p.x, p.z, pl.x, pl.z);
  // Aimed at, hurt, or bullets flying right by: they run after all.
  const shot = g.weapons.lastShotT !== undefined && g.time - g.weapons.lastShotT < 0.3 && dp < 10 && !G.accused;
  if (p.state === 'hands' || p.health < G.hp || shot) {
    if (g.speech) g.speech.say(p, 'aimed', { cd: 2, force: true });
    endGrief(p, true);
    return;
  }
  if (b.removed || !(b.dead || b.wounded) || G.t > 150 || dp > 120) { endGrief(p, false); return; }
  const medics = R && R.unit && R.unit.body === b && R.unit.medics.some((m) => dist(m.x, m.z, b.x, b.z) < 4);
  const face = Math.atan2(b.x - p.x, b.z - p.z), d = dist(p.x, p.z, b.x, b.z);
  // Whoever did it, coming close on foot: an outburst, and the bold go
  // for him with their fists.
  if (!G.accused && !pl.vehicle && !pl.dead && dp < 4.5 && b.killer === 'player') {
    G.accused = true;
    if (g.speech) g.speech.say(p, 'coupleAccuse', { cd: 1, force: true });
    if (p.bold && !(p.outfit && p.outfit.female) && !g.input.aiming() && rand() < 0.6) {
      p.grief = null; p.persistent = false; p.state = 'wander';
      p.brain = rageBrain; p.rageT = 0; p.rageCd = 0.9;
      return;
    }
  }
  if (medics) G.phase = 'back';
  if (G.phase === 'run') {
    p.speed = d > 3 ? 4 : 2; p.anim = d > 3 ? 'run' : 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(face, true, 1), 9, dt);
    const moved = p.move(dt, true);
    if (!moved) p.heading = p.steerFree(p.heading + 0.8, true);
    // (beside them, or as near as the wall lets: down on the knees)
    G.stall = !moved && d < 1.6 ? (G.stall || 0) + dt : 0;
    if (d < 0.85 || G.stall > 0.8) { G.phase = 'kneel'; G.t0 = G.t; }
    else if (G.t > 25) endGrief(p, false);
    return;
  }
  p.speed = 0;
  if (G.phase === 'back') {
    // The medics have them: a few steps back, watching, wiping the eyes.
    if (d < 2.4) {
      p.heading = face + Math.PI; p.speed = 0.7; p.anim = 'walk';
      if (!p.move(dt, true)) { p.speed = 0; p.anim = 'idle'; }
      return;
    }
    p.heading = dampAngle(p.heading, face, 5, dt);
    p.anim = 'idle';
    if ((G.cryT -= dt) <= 0) { G.cryT = rand.range(6, 11); if (g.speech && dp < 30) g.speech.say(p, 'coupleWait', { cd: 4 }); }
    return;
  }
  // Kneeling by them.
  p.heading = dampAngle(p.heading, face, 6, dt);
  const someoneCalled = b.called || (b.helper && b.helper !== p && !b.helper.removed && b.helper.aidOf === b);
  if (!someoneCalled && G.t - G.t0 > G.callT && G.t - G.t0 < G.callT + 5) {
    // On the phone to the SAMU, still on their knees.
    p.anim = 'phone';
    if (!G.rang) { G.rang = true; if (g.speech) g.speech.say(p, 'coupleCall', { cd: 1, force: true }); }
    if (G.t - G.t0 > G.callT + 4.5) b.called = true;
    return;
  }
  p.anim = 'mourn';
  if ((G.cryT -= dt) <= 0) {
    G.cryT = rand.range(4, 8);
    if (g.speech && dp < 30) g.speech.say(p, 'coupleGrief', { cd: 3 });
  }
  // (shaking them by the shoulder, now and then)
  if ((G.shakeT -= dt) <= 0) {
    G.shakeT = rand.range(3, 6);
    const r = b.rag;
    if (r && r.physical && r.hit && dp < 60) r.hit(rand() < 0.5 ? 4 : 6, Math.sin(p.heading) * 6, 3, Math.cos(p.heading) * 6);
  }
}
