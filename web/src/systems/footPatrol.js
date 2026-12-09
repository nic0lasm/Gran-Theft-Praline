// Police on foot: now and then, with no chase on, two officers walk the
// pavement near the player, side by side, guns holstered. Every so often
// they stop someone for an identity check (« contrôle d'identité ») —
// papers handed over, a look, « bonne journée » — and now and then the
// one they stopped runs for it: a sprint, a tackle, the cuffs, and he is
// walked off between them, hands behind his back. Any crime of the
// player's hands the two of them over to the police proper.

import { Ped } from './peds.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';

function walkTo(p, x, z, dt, near, speed = 1.3) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = speed; p.anim = speed > 2.2 ? 'run' : 'walk';
  const want = Math.atan2(x - p.x, z - p.z);
  // (the last steps straight there when nothing is in the way)
  if (d < 2.5 && p.game.grid.clearPath(p.x, p.z, x, z, 0.3)) {
    p.heading = dampAngle(p.heading, want, 8, dt);
    const k = Math.min(1, (p.vs || speed) * dt / d);
    p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.moved = true;
    return false;
  }
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// Both officers. The first leads (walks the pavement, picks who to check,
// does the talking); the second keeps at his side.
function patrolBrain(p, dt) {
  const g = p.game, P = g.footPatrol.s;
  if (!P || (P.a !== p && P.b !== p)) { p.brain = null; return; }
  const lead = P.a === p, o = lead ? P.b : P.a;
  const S = P.subject;
  if (P.phase === 'walk' || P.phase === 'away') {
    if (lead) {
      p.speed = 1.25; p.anim = 'walk';
      // Along the pavement, turning at the end of it.
      P.turnT -= dt;
      if (P.turnT <= 0) { P.turnT = rand.range(6, 14); P.head += rand.range(-0.7, 0.7); }
      if (P.phase === 'away') P.head = Math.atan2(p.x - g.player.x, p.z - g.player.z);
      p.heading = dampAngle(p.heading, p.steerFree(P.head, false, 2), 4, dt);
      if (!p.move(dt, false)) { P.head = p.steerFree(p.heading + Math.PI * 0.6, false); }
    } else {
      // (at his partner's right, a step behind)
      const h = o.heading, tx = o.x + Math.cos(h) * -0.85 - Math.sin(h) * 0.3, tz = o.z - Math.sin(h) * -0.85 - Math.cos(h) * 0.3;
      if (walkTo(p, tx, tz, dt, 0.3, dist(p.x, p.z, tx, tz) > 2 ? 2.4 : 1.35)) p.heading = dampAngle(p.heading, o.heading, 5, dt);
    }
    return;
  }
  if (P.phase === 'approach' || P.phase === 'check') {
    const tx = S.x + Math.sin(S.heading) * (lead ? 1 : 1.4) + Math.cos(S.heading) * (lead ? 0 : 0.9);
    const tz = S.z + Math.cos(S.heading) * (lead ? 1 : 1.4) - Math.sin(S.heading) * (lead ? 0 : 0.9);
    if (walkTo(p, tx, tz, dt, 0.35, 1.5)) {
      p.heading = dampAngle(p.heading, Math.atan2(S.x - p.x, S.z - p.z), 6, dt);
      if (lead && P.phase === 'check') p.anim = 'talk';
    }
    return;
  }
  if (P.phase === 'chase') {
    // After him; the leader tackles within reach, the other one follows.
    if (P.t < 0.9) { p.speed = 0; p.anim = 'idle'; p.heading = dampAngle(p.heading, Math.atan2(S.x - p.x, S.z - p.z), 6, dt); return; }
    if (S.rag || S.fly) return;
    if (walkTo(p, S.x, S.z, dt, lead ? 1.05 : 2, lead ? 5.4 : 5) && lead) {
      const l = dist(p.x, p.z, S.x, S.z) || 1;
      S.fly = { vx: (S.x - p.x) / l * 3.4, vz: (S.z - p.z) / l * 3.4, vy: 0.5, spin: 2.2 };
      S.ko = rand.range(4, 6);
      g.audio.punch();
      P.phase = 'cuff'; P.t = 0;
      if (g.speech) g.speech.say(p, 'stopGotYou', { force: true });
    }
    return;
  }
  if (P.phase === 'cuff') {
    if (dist(p.x, p.z, S.x, S.z) > 1.1) { walkTo(p, S.x, S.z, dt, 0.9, 2); return; }
    p.speed = 0; p.anim = lead ? 'kneel' : 'idle';
    p.heading = dampAngle(p.heading, Math.atan2(S.x - p.x, S.z - p.z), 6, dt);
    return;
  }
  if (P.phase === 'escort') {
    // A hand on each arm, walking him off.
    const side = lead ? 1 : -1, h = S.heading;
    walkTo(p, S.x + Math.cos(h) * 0.55 * side - Math.sin(h) * 0.15, S.z - Math.sin(h) * 0.55 * side - Math.cos(h) * 0.15, dt, 0.2, 1.4);
    if (p.speed === 0) p.heading = dampAngle(p.heading, S.heading, 6, dt);
  }
}

// The one stopped: papers out, or off at a sprint.
function subjectBrain(p, dt) {
  const g = p.game, P = g.footPatrol.s;
  if (!P || P.subject !== p) { p.brain = null; return; }
  const c = P.a;
  if (P.phase === 'approach' || P.phase === 'check') {
    p.speed = 0;
    p.heading = dampAngle(p.heading, Math.atan2(c.x - p.x, c.z - p.z), 5, dt);
    // (the papers held out, then back in the pocket)
    p.anim = P.phase === 'check' && P.t > 1.5 && P.t < P.dur - 2 ? 'shake' : 'idle';
    return;
  }
  if (P.phase === 'chase') {
    p.speed = Math.max(3.7, 5 - P.t * 0.08); p.anim = 'run';
    const away = Math.atan2(p.x - c.x, p.z - c.z);
    p.heading = dampAngle(p.heading, p.steerFree(away, true, 2), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + Math.PI / 2, true);
    return;
  }
  if (P.phase === 'cuff') { p.speed = 0; p.anim = 'idle'; return; }
  if (P.phase === 'escort') {
    p.speed = 1.3; p.anim = 'escorted';
    P.head = P.head ?? Math.atan2(p.x - g.player.x, p.z - g.player.z);
    p.heading = dampAngle(p.heading, p.steerFree(P.head, false, 2), 3, dt);
    if (!p.move(dt, false)) P.head = p.steerFree(p.heading + 1.2, false);
  }
}

export class FootPatrol {
  constructor(game) {
    this.game = game;
    this.s = null;
    this.cd = rand.range(30, 70);
  }

  reset() {
    if (this.s) this.dispose(this.s);
    this.cd = rand.range(40, 90);
  }

  update(dt) {
    const g = this.game, S = this.s;
    if (S) { this.tick(S, dt); return; }
    this.cd -= dt;
    if (this.cd > 0) return;
    this.cd = rand.range(15, 30);
    if (g.police.wanted > 0 || g.police.cops.length || g.interior) return;
    if (this.start()) this.cd = rand.range(90, 180);
  }

  // Two officers on the pavement 35-60 m off, out of sight.
  start() {
    const g = this.game, pl = g.player, grid = g.grid, cam = g.camera;
    const fx = -Math.sin(g.cam.yaw), fz = -Math.cos(g.cam.yaw);
    for (let k = 0; k < 12; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(35, 60);
      const x = pl.x + Math.cos(a) * r, z = pl.z + Math.sin(a) * r;
      if (((x - pl.x) * fx + (z - pl.z) * fz) / r > 0.2) continue; // (not in front of the camera)
      const t = grid.type(x, z);
      if (t !== T.OPEN && t !== T.PLAZA) continue;
      if (grid.blocked(x + 1, z) || grid.blocked(x - 1, z) || grid.blocked(x, z + 1) || grid.blocked(x, z - 1)) continue;
      const head = Math.atan2(pl.x - x, pl.z - z) + rand.range(-0.8, 0.8);
      const mk = (ox) => {
        const c = new Ped(g, x + ox, z, { cop: true, persistent: true });
        c.footCop = true;
        c.h.gun.visible = false; c.h.setSlung(null, true);
        c.heading = head; c.brain = patrolBrain;
        g.peds.list.push(c);
        return c;
      };
      const A = mk(0), B = mk(0.9);
      this.s = { a: A, b: B, phase: 'walk', t: 0, head, turnT: rand.range(5, 10), checkT: rand.range(8, 18), subject: null, life: 0 };
      return true;
    }
    return false;
  }

  tick(S, dt) {
    const g = this.game, pl = g.player, A = S.a, B = S.b;
    S.t += dt; S.life += dt;
    // A crime: the police proper take over.
    if (g.police.wanted > 0) { this.handOver(S); return; }
    if (A.removed || B.removed || A.dead || B.dead) { this.handOver(S); return; }
    const d = dist(A.x, A.z, pl.x, pl.z);
    if (d > 140 || (S.phase === 'away' && d > 80) || (S.phase === 'escort' && (d > 90 || S.t > 80))) { this.dispose(S); return; }
    if (S.phase === 'walk') {
      if (S.life > 150) { S.phase = 'away'; return; }
      S.checkT -= dt;
      if (S.checkT <= 0) {
        S.checkT = rand.range(12, 26);
        const p = this.pickSubject(A);
        if (p) {
          p.releaseActivity && p.releaseActivity();
          p.persistent = true; p.brain = subjectBrain; p.footChecked = true;
          S.subject = p; S.phase = 'approach'; S.t = 0;
          if (g.speech) g.speech.say(A, 'idCheck', { force: true });
        }
      }
      return;
    }
    const P = S.subject;
    if (!P || P.removed || P.dead) { this.release(S); return; }
    if (S.phase === 'approach') {
      if (dist(A.x, A.z, P.x, P.z) < 1.4 || S.t > 15) {
        // 10 % run for it as soon as they see who it is.
        if (rand() < 0.1) { this.bolt(S); return; }
        S.phase = 'check'; S.t = 0; S.dur = rand.range(9, 14); S.lineT = 2;
      }
      return;
    }
    if (S.phase === 'check') {
      S.lineT -= dt;
      if (S.lineT <= 0 && g.speech) {
        S.lineT = rand.range(3, 4.5);
        const pedTalks = (S.said = !S.said);
        g.speech.say(pedTalks ? P : A, pedTalks ? 'idPed' : 'idCop', { cd: 1.5 });
      }
      if (S.t > 4 && !S.boltRolled) { S.boltRolled = true; if (rand() < 0.04) { this.bolt(S); return; } }
      if (S.t > S.dur) {
        if (g.speech) g.speech.say(A, 'idOk', { force: true });
        this.release(S);
      }
      return;
    }
    if (S.phase === 'chase') {
      if (dist(A.x, A.z, P.x, P.z) > 45 || S.t > 30) { this.release(S, true); return; }
      return;
    }
    if (S.phase === 'cuff') {
      // (back on his feet after the tackle, hands behind his back)
      if (S.t > 5 && !P.rag && !P.fly && !P.getup) { S.phase = 'escort'; S.t = 0; P.ko = 0; S.head = null; }
    }
  }

  pickSubject(A) {
    const g = this.game, fx = Math.sin(A.heading), fz = Math.cos(A.heading);
    let best = null, bd = 9;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.cop || p.persistent || p.brain || p.jogger || p.leader || p.footChecked || p.hostage) continue;
      if (p.state !== 'wander' && p.state !== 'idle' && p.state !== 'smoke' && p.state !== 'phone') continue;
      if (p.followers && p.followers.length) continue;
      const dx = p.x - A.x, dz = p.z - A.z;
      if (Math.abs(dx) > bd || Math.abs(dz) > bd) continue;
      const d = Math.hypot(dx, dz);
      if (d > bd || d < 1.5 || (dx * fx + dz * fz) < d * 0.3) continue;
      bd = d; best = p;
    }
    return best;
  }

  bolt(S) {
    const g = this.game, P = S.subject;
    S.phase = 'chase'; S.t = 0;
    if (g.speech) { g.speech.say(P, 'idRun', { force: true }); g.speech.say(S.a, 'copShout', { force: true, cd: 0 }); }
    g.peds.spectate && g.peds.spectate(P.x, P.z, 25, 2, 5);
  }

  // The one checked goes on his way (or got away).
  release(S, got = false) {
    const P = S.subject;
    if (P && !P.removed) {
      P.brain = null; P.persistent = false;
      if (!P.dead) { P.state = got ? 'flee' : 'wander'; P.timer = got ? 8 : 4; if (got) P.threat = { x: S.a.x, z: S.a.z }; }
    }
    S.subject = null; S.phase = 'walk'; S.t = 0;
  }

  handOver(S) {
    const g = this.game, Pol = g.police;
    if (S.subject && !S.subject.removed) this.release(S, true);
    for (const c of [S.a, S.b]) {
      if (c.removed || c.dead) continue;
      c.brain = null; c.persistent = false; c.footCop = false;
      c.h.gun.visible = true;
      c.state = 'chase'; c.leaving = Pol.wanted === 0;
      if (Pol.cops.indexOf(c) < 0) Pol.cops.push(c);
    }
    this.s = null;
  }

  dispose(S) {
    for (const c of [S.a, S.b, S.subject]) if (c && !c.removed && (c.footCop || c === S.subject)) { c.brain = null; c.remove(); }
    this.s = null;
  }
}
