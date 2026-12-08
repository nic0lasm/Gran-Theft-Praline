// The SAMU: someone falls in the street near the player and, a little
// later, an ambulance comes under its blue lights. Two medics get out,
// kneel by the body, try to bring it back (sometimes they do: the person
// gets up, shaken) or lift it away, then drive off.

import { Vehicle } from '../entities/vehicle.js';
import { Driver } from './traffic.js';
import { Ped } from './peds.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';

const MEDIC = { skin: 0xdc9672, hair: 0x2b1d14, top: 0xf0f0f0, bottom: 0x1d3f8a, shoes: 0x111111, role: 'scrubs', sleeves: 'short', legs: 'pants', hairStyle: 'buzz' };

export class RescueService {
  constructor(game) {
    this.game = game;
    this.unit = null; // the ambulance on its way or on the scene
    this.calls = []; // bodies waiting for it
    this.cd = 15;
    game.events.on('pedDied', (p) => this.report(p));
  }

  report(p) {
    const g = this.game;
    if (g.interior || p.cop || p.persistent || p.managed || p.medic || p.inVehicle) return;
    if (dist(p.x, p.z, g.player.x, g.player.z) > 110) return;
    p.rescue = true; // keeps the body until help comes
    this.calls.push(p);
  }

  update(dt) {
    const g = this.game;
    this.calls = this.calls.filter((p) => !p.removed && p.dead && dist(p.x, p.z, g.player.x, g.player.z) < 160);
    this.cd -= dt;
    if (!this.unit) {
      // A few seconds after the first call (somebody phones), one ambulance.
      if (this.calls.length && this.cd <= 0 && !g.interior) {
        const first = this.calls[0];
        first.callT = (first.callT || 0) + dt;
        if (first.callT > 6) this.dispatch(first);
      }
      return;
    }
    this.unitUpdate(this.unit, dt);
  }

  dispatch(body) {
    const g = this.game, grid = g.grid, pl = g.player;
    let paths = 0;
    for (let tries = 0; tries < 25; tries++) {
      const a = rand() * Math.PI * 2, r = rand.range(90, 150);
      const x = body.x + Math.sin(a) * r, z = body.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 2) continue;
      const dp = dist(x, z, pl.x, pl.z);
      if (dp < 60 || dp > 160) continue;
      if (g.vehicles.some((o) => dist(o.x, o.z, x, z) < 9)) continue;
      const v = new Vehicle('ambulance', x, z, Math.atan2(body.x - x, body.z - z), 0xf4f4f4);
      if (v.samplePoints().some((p) => grid.blocked(p.x, p.z))) continue;
      // A road that really leads there (not across the river or a dead end).
      const kb = this.kerb(body);
      if (kb && ++paths <= 5) {
        const path = grid.findPath(x, z, kb.x, kb.z, 25000, 1.3);
        if (!path || pathLen(path) > dist(x, z, kb.x, kb.z) * 1.8 + 40) continue;
      }
      v.siren = true;
      v.rescue = true;
      v.ai = new Driver(v, { mode: 'follow', cruise: 17 });
      v.ai.target = this.kerb(body) || { x: body.x, z: body.z };
      v.crew = [];
      for (let k = 0; k < 2; k++) {
        const c = new Ped(g, x, z, { outfit: { ...MEDIC, female: rand() < 0.4 }, persistent: true });
        c.medic = true; c.inVehicle = v; c.unit = v;
        g.peds.list.push(c);
        v.crew.push(c);
      }
      v.driver = v.crew[0];
      g.addVehicle(v);
      this.unit = { v, body, phase: 'drive', t: 0, medics: v.crew.slice() };
      return;
    }
    this.cd = 5; // try again soon
  }

  // Put the ambulance back on a road 25-50 m from the body, unseen.
  reroute(u, b) {
    const g = this.game, grid = g.grid, v = u.v, pl = g.player;
    for (let tries = 0; tries < 20; tries++) {
      const a = rand() * Math.PI * 2, r = rand.range(25, 50);
      const x = b.x + Math.sin(a) * r, z = b.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 2) continue;
      const dp = dist(x, z, pl.x, pl.z);
      if (dp < 25 || g.traffic.inView({ x, z }, dp)) continue;
      if (g.vehicles.some((o) => o !== v && dist(o.x, o.z, x, z) < 8)) continue;
      v.x = x; v.z = z; v.vx = v.vz = 0;
      v.heading = Math.atan2(b.x - x, b.z - z);
      v.ai.path = null; v.ai.pathT = 0; v.ai.stuckT = 0; v.ai.stuckCount = 0;
      return true;
    }
    return false;
  }

  // The road beside the body.
  kerb(p) {
    const r = this.game.grid.findNearest(p.x, p.z, (t) => t === T.ROAD, 18);
    return r ? { x: r.x, z: r.z } : null;
  }

  unitUpdate(u, dt) {
    const g = this.game, v = u.v;
    u.t += dt;
    const lost = v.removed || v.dead || u.medics.some((m) => m.dead || m.removed || m.rag);
    if (lost) { this.why = 'lost ' + u.medics.map((m) => [m.dead, m.removed, !!m.rag]).join('|'); this.abandon(u); return; }
    const pl = g.player;
    if (u.phase === 'drive') {
      if (v.driver === 'player' || !v.ai) { this.why = 'stolen'; this.abandon(u); return; } // stolen
      const b = u.body;
      if (b.removed || !b.dead) u.body = b = this.calls.find((p) => p !== b) || null;
      if (!b) { this.leave(u); return; }
      const d = dist(v.x, v.z, b.x, b.z);
      if ((v.ai.pathT || 0) <= 0) v.ai.target = this.kerb(b) || { x: b.x, z: b.z };
      // Far from the player and still stuck after a long while: it was there all along.
      if (u.t > 75 && dist(v.x, v.z, pl.x, pl.z) > 120) { this.why = 'far'; this.abandon(u); return; }
      // Held up out of sight (a jam, a dead end): it finds another way,
      // which the player never sees.
      u.stuckT = v.speed < 0.5 ? (u.stuckT || 0) + dt : 0;
      if (u.stuckT > 6 && d > 30 && dist(v.x, v.z, pl.x, pl.z) > 45 && !g.traffic.inView(v, dist(v.x, v.z, pl.x, pl.z))) { u.stuckT = 0; this.reroute(u, b); }
      // Slowing down on the way in, to pull up beside the body.
      v.ai.cruise = d < 45 ? Math.max(5, d * 0.35) : 17;
      if (d < 8 + v.speed * 0.5 || (d < 24 && v.speed < 0.6 && u.t > 20)) {
        v.ai.mode = 'stop';
        if (v.speed < 0.8) this.dismount(u);
      }
    } else if (u.phase === 'care') {
      // Both medics busy on the body (their brains do the work).
      if (u.medics.every((m) => m.job && m.job.done)) {
        // The next body nearby, if any, else back in.
        const next = this.calls.find((p) => p !== u.body && dist(p.x, p.z, v.x, v.z) < 30);
        if (next) { u.body = next; for (const m of u.medics) m.job = { body: next, phase: 'go', t: 0, side: m.job.side }; }
        else { u.phase = 'back'; for (const m of u.medics) m.job = { back: true, t: 0 }; }
      }
    } else if (u.phase === 'back') {
      if (u.medics.every((m) => m.job && m.job.inside)) this.leave(u);
    } else if (u.phase === 'leave') {
      if (dist(v.x, v.z, pl.x, pl.z) > 140 || u.t > 90) {
        for (const m of u.medics) { m.inVehicle = null; m.remove(); }
        g.removeVehicle(v);
        this.unit = null; this.cd = 25;
      }
    }
  }

  dismount(u) {
    const v = u.v;
    v.siren = true; // lights stay on at the scene
    let side = 1;
    for (const m of u.medics) {
      const p = v.doorPoint(side);
      if (!this.game.grid.blocked(p.x, p.z)) { m.x = p.x; m.z = p.z; }
      m.inVehicle = null;
      m.state = 'wander';
      m.job = { body: u.body, phase: 'go', t: 0, side };
      m.brain = medicBrain;
      side = -side;
    }
    v.crew = [];
    v.driver = null;
    u.phase = 'care';
  }

  leave(u) {
    const v = u.v;
    u.phase = 'leave'; u.t = 0;
    v.siren = false;
    v.crew = u.medics.slice();
    for (const m of u.medics) { m.brain = null; m.job = null; m.inVehicle = v; m.sync(); }
    v.driver = u.medics[0];
    if (!v.ai) v.ai = new Driver(v);
    v.ai.mode = 'stop'; v.ai.departT = 1.2; v.ai.target = null;
  }

  // Something went wrong (shot at, car stolen or burnt): the crew is on its own.
  abandon(u) {
    for (const m of u.medics) {
      if (m.removed) continue;
      m.brain = null; m.job = null; m.persistent = false;
      if (!m.dead && !m.inVehicle) { m.state = 'flee'; m.threat = { x: this.game.player.x, z: this.game.player.z }; m.timer = 10; }
    }
    if (u.v.driver && u.v.driver !== 'player' && !u.v.driver.dead) { u.v.siren = false; if (u.v.ai) u.v.ai.mode = 'cruise'; }
    for (const p of this.calls) p.rescue = false;
    this.unit = null; this.cd = 40;
  }
}

// A medic on foot: to the body, kneel and work on it, then back to the van.
function medicBrain(p, dt) {
  const g = p.game, j = p.job, v = p.unit;
  if (!j) { p.brain = null; return; }
  j.t += dt;
  if (j.back) {
    const door = v.doorPoint(p === v.driver || p === (g.rescue.unit && g.rescue.unit.medics[0]) ? 1 : -1);
    if (walkTo(p, door.x, door.z, dt, 0.7) || j.t > 25) { j.inside = true; p.anim = 'idle'; p.speed = 0; }
    return;
  }
  const b = j.body;
  if (j.phase === 'go') {
    if (!b || b.removed) { j.done = true; return; }
    // Kneel beside the body, each medic on a free side of it.
    if (!j.spot) {
      const taken = (g.rescue.unit ? g.rescue.unit.medics : []).map((m) => m !== p && m.job && m.job.spot).filter(Boolean);
      const spots = [[0.75 * j.side, 0], [-0.75 * j.side, 0], [0, 0.85 * j.side], [0, -0.85 * j.side]];
      for (const [ox, oz] of spots) {
        const x = b.x + ox, z = b.z + oz;
        if (g.grid.blocked(x, z) || taken.some((q) => dist(q.x, q.z, x, z) < 0.9)) continue;
        j.spot = { x, z }; break;
      }
      if (!j.spot) j.spot = { x: b.x, z: b.z + 0.8 * j.side };
    }
    const tx = j.spot.x, tz = j.spot.z;
    if (walkTo(p, tx, tz, dt, 0.35, 2.6) || j.t > 30) { j.phase = 'care'; j.t = 0; j.dur = rand.range(7, 10); }
    return;
  }
  if (j.phase === 'care') {
    p.speed = 0; p.anim = 'kneel';
    if (b && !b.removed) p.heading = dampAngle(p.heading, Math.atan2(b.x - p.x, b.z - p.z), 6, dt);
    if (j.t < j.dur) return;
    j.done = true; p.anim = 'idle';
    // The first medic to finish decides: brought back, or taken away.
    if (b && !b.removed && b.dead && !b.cared) {
      b.cared = true;
      if (rand() < 0.45 && b.rag) revive(b);
      else { b.rescue = false; b.remove(); g.hud && dist(b.x, b.z, g.player.x, g.player.z) < 25 && g.hud.toast('Les secours emportent le corps.'); }
    }
  }
}

function pathLen(path) {
  let L = 0;
  for (let i = 1; i < path.length; i++) L += dist(path[i - 1].x, path[i - 1].z, path[i].x, path[i].z);
  return L;
}

function walkTo(p, x, z, dt, near, speed = 1.9) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = speed; p.anim = speed > 2.2 ? 'run' : 'walk';
  p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(x - p.x, z - p.z), true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// Back from the dead: the ragdoll comes alive and gets up by itself.
function revive(b) {
  const g = b.game;
  b.dead = false; b.health = 35; b.state = 'flee'; b.rescue = false;
  b.threat = { x: b.x + 1, z: b.z }; b.timer = 8;
  if (dist(b.x, b.z, g.player.x, g.player.z) < 30) g.hud.toast('Les secours l’ont ranimé.');
}
