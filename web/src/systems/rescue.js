// The SAMU: someone falls in the street near the player and, a little
// later, an ambulance comes under its blue lights. Two medics get out,
// kneel by the body, try to bring it back (sometimes they do: the person
// gets up, shaken) or lift it away, then drive off.

import { Vehicle, fitsAt } from '../entities/vehicle.js';
import { Driver } from './traffic.js';
import { Ped } from './peds.js';
import { T } from '../world/grid.js';
import * as THREE from 'three';
import { dist, rand, dampAngle } from '../util.js';

const MEDIC = { skin: 0xdc9672, hair: 0x2b1d14, top: 0xf0f0f0, bottom: 0x1d3f8a, shoes: 0x111111, role: 'scrubs', sleeves: 'short', legs: 'pants', hairStyle: 'buzz' };

export class RescueService {
  constructor(game) {
    this.game = game;
    this.unit = null; // the ambulance on its way or on the scene
    this.calls = []; // bodies waiting for it
    this.cd = 15;
    game.events.on('pedDied', (p) => this.report(p));
    game.events.on('pedWounded', (p) => this.report(p));
  }

  report(p) {
    const g = this.game;
    if (g.interior || p.cop || p.persistent || p.managed || p.medic || p.inVehicle || this.calls.includes(p)) return;
    if (dist(p.x, p.z, g.player.x, g.player.z) > 110) return;
    p.rescue = true; // keeps the body until help comes
    this.calls.push(p);
  }

  update(dt) {
    const g = this.game;
    this.calls = this.calls.filter((p) => !p.removed && (p.dead || p.wounded) && dist(p.x, p.z, g.player.x, g.player.z) < 160);
    this.cd -= dt;
    if (!this.unit) {
      // A few seconds after the first call (somebody phones), one ambulance.
      if (this.calls.length && this.cd <= 0 && !g.interior) {
        const first = this.calls[0];
        first.callT = (first.callT || 0) + dt;
        // (once a passer-by has phoned; else someone out of sight did)
        if (first.callT > (first.called ? 3 : first.helper ? 40 : 14)) this.dispatch(first);
      }
      return;
    }
    this.unitUpdate(this.unit, dt);
  }

  dispatch(body) {
    const g = this.game;
    const v = spawnUnit(g, 'ambulance', 0xf4f4f4, body, kerbOf(g, body), () => ({ ...MEDIC, female: rand() < 0.4 }), 2);
    if (!v) { this.cd = 5; return; } // try again soon
    v.rescue = true;
    for (const c of v.crew) c.medic = true;
    this.unit = { v, body, phase: 'drive', t: 0, medics: v.crew.slice() };
  }

  // The player phones the 15 for himself: an ambulance comes to where he
  // is, the medics see to him there (and he is back on his feet).
  callPlayer() {
    const g = this.game, pl = g.player;
    if (this.unit) return 'busy';
    if (pl.health >= 95) return 'fine';
    const v = spawnUnit(g, 'ambulance', 0xf4f4f4, pl, kerbOf(g, pl), () => ({ ...MEDIC, female: rand() < 0.4 }), 2);
    if (!v) return null;
    v.rescue = true;
    for (const c of v.crew) c.medic = true;
    this.unit = { v, body: pl, phase: 'drive', t: 0, medics: v.crew.slice(), forPlayer: true };
    return 'coming';
  }

  reroute(u, b) { return rerouteUnit(this.game, u.v, b); }

  // The road beside the body.
  kerb(p) { return kerbOf(this.game, p); }

  unitUpdate(u, dt) {
    const g = this.game, v = u.v;
    u.t += dt;
    const lost = v.removed || v.dead || u.medics.some((m) => m.dead || m.removed || m.rag);
    if (lost) { this.why = 'lost ' + u.medics.map((m) => [m.dead, m.removed, !!m.rag]).join('|'); this.abandon(u); return; }
    const pl = g.player;
    if (u.phase === 'drive') {
      if (v.driver === 'player' || !v.ai) { this.why = 'stolen'; this.abandon(u); return; } // stolen
      let b = u.body;
      if (b === pl && (pl.health <= 0 || g.interior)) { this.abandon(u); return; }
      if (b !== pl && (b.removed || !(b.dead || b.wounded))) u.body = b = this.calls.find((p) => p !== b) || null;
      if (!b) { this.leave(u); return; }
      const d = dist(v.x, v.z, b.x, b.z);
      if ((v.ai.pathT || 0) <= 0) v.ai.target = this.kerb(b) || { x: b.x, z: b.z };
      // Far from the player and still stuck after a long while: it was there all along.
      if (u.t > 75 && dist(v.x, v.z, pl.x, pl.z) > 120) { this.why = 'far'; this.abandon(u); return; }
      // Held up out of sight (a jam, a dead end): it finds another way,
      // which the player never sees.
      if (noProgress(u, d, dt) && d > 30 && dist(v.x, v.z, pl.x, pl.z) > 45 && !g.traffic.inView(v, dist(v.x, v.z, pl.x, pl.z))) this.reroute(u, b);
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
    // (the player walks about: the spot follows him)
    if (b === g.player && dist(j.spot.x, j.spot.z, b.x, b.z) > 1.6) { const a = Math.atan2(p.x - b.x, p.z - b.z); j.spot = { x: b.x + Math.sin(a) * 0.8, z: b.z + Math.cos(a) * 0.8 }; }
    const tx = j.spot.x, tz = j.spot.z;
    if (walkTo(p, tx, tz, dt, 0.35, 2.6) || j.t > 30) { j.phase = 'care'; j.t = 0; j.dur = b === g.player ? rand.range(5, 7) : rand.range(7, 10); }
    return;
  }
  if (j.phase === 'care' && b === g.player) {
    // On his feet: dressings, a look in his eyes, a pat on the arm.
    if (dist(p.x, p.z, b.x, b.z) > 2.4 || g.player.vehicle) { j.phase = 'go'; j.spot = null; return; }
    p.speed = 0; p.anim = j.t % 3 < 2 ? 'atm' : 'talk';
    p.heading = dampAngle(p.heading, Math.atan2(b.x - p.x, b.z - p.z), 6, dt);
    if (j.t < j.dur) return;
    j.done = true; p.anim = 'idle';
    const u = g.rescue.unit;
    if (u && u.forPlayer && !u.healed) {
      u.healed = true;
      g.player.health = 100;
      g.hud.toast('Le SAMU vous a soigné. « Et évitez les ennuis, hein. »');
      if (g.speech) g.speech.say(p, 'medicDone', { force: true });
    }
    return;
  }
  if (j.phase === 'care') {
    p.speed = 0; p.anim = 'kneel';
    if (b && !b.removed) p.heading = dampAngle(p.heading, Math.atan2(b.x - p.x, b.z - p.z), 6, dt);
    if (b && b.wounded) b.bleedT = Math.max(b.bleedT, 12); // the bleeding is held
    if (j.t < j.dur) return;
    j.done = true; p.anim = 'idle';
    // The first medic to finish decides: brought back, or taken away.
    if (b && !b.removed && (b.dead || b.wounded) && !b.cared) {
      b.cared = true;
      if (b.wounded ? rand() < 0.9 : rand() < 0.45 && b.rag) revive(b);
      else if (b.wounded) { b.wounded = false; b.die(null); b.rescue = false; b.remove(); }
      else { b.rescue = false; b.remove(); g.hud && dist(b.x, b.z, g.player.x, g.player.z) < 25 && g.hud.toast('Les secours emportent le corps.'); }
    }
  }
}

// No metre gained toward the scene for a while (stuck, lost or going
// round in circles): true once, then it starts counting again.
export function noProgress(u, d, dt) {
  if (u.best === undefined || d < u.best - 4) { u.best = d; u.since = 0; return false; }
  u.since += dt;
  if (u.since < 9) return false;
  u.since = 0; u.best = undefined;
  return true;
}

// The road beside a point.
export function kerbOf(g, p) {
  const r = g.grid.findNearest(p.x, p.z, (t) => t === T.ROAD, 18);
  return r ? { x: r.x, z: r.z } : null;
}

// An emergency vehicle and its crew, 90-150 m from the scene on a road
// that leads there, siren on, driving to the kerb by it.
export function spawnUnit(g, type, paint, scene, kb, outfit, n) {
  const grid = g.grid, pl = g.player;
  let paths = 0;
  for (let tries = 0; tries < 25; tries++) {
    const a = rand() * Math.PI * 2, r = rand.range(90, 150);
    const x = scene.x + Math.sin(a) * r, z = scene.z + Math.cos(a) * r;
    if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 2) continue;
    const dp = dist(x, z, pl.x, pl.z);
    if (dp < 60 || dp > 160) continue;
    if (g.vehicles.some((o) => dist(o.x, o.z, x, z) < 9)) continue;
    if (!fitsAt(type, x, z, Math.atan2(scene.x - x, scene.z - z), grid)) continue;
    const v = new Vehicle(type, x, z, Math.atan2(scene.x - x, scene.z - z), paint);
    // A road that really leads there (not across the river or a dead end).
    if (kb && ++paths <= 5) {
      const path = grid.findPath(x, z, kb.x, kb.z, 25000, 1.3);
      if (!path || pathLen(path) > dist(x, z, kb.x, kb.z) * 1.8 + 40) continue;
    }
    v.siren = true;
    v.ai = new Driver(v, { mode: 'follow', cruise: 17 });
    v.ai.target = kb || { x: scene.x, z: scene.z };
    v.crew = [];
    for (let k = 0; k < n; k++) {
      const c = new Ped(g, x, z, { outfit: outfit(), persistent: true });
      c.inVehicle = v; c.unit = v;
      g.peds.list.push(c);
      v.crew.push(c);
    }
    v.driver = v.crew[0];
    g.addVehicle(v);
    return v;
  }
  return null;
}

// Put a unit back on a road 25-50 m from the scene, unseen.
export function rerouteUnit(g, v, b) {
  const grid = g.grid, pl = g.player;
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
  b.dead = false; b.wounded = false; b.health = 40; b.state = 'flee'; b.rescue = false;
  b.threat = { x: b.x + 1, z: b.z }; b.timer = 8;
  if (dist(b.x, b.z, g.player.x, g.player.z) < 30) g.hud.toast('Les secours l’ont ranimé.');
}

// ---- Sapeurs-pompiers ------------------------------------------------------
// A car blown up near the player burns on as a wreck. A fire engine comes,
// two firefighters walk up and put it out with their hoses, then leave.

const FIREFIGHTER = { skin: 0xe0ac87, hair: 0x2b1d14, top: 0x1c2336, bottom: 0x1c2336, shoes: 0x111111, hat: 0xd9d4c4, sleeves: 'long', legs: 'pants', hairStyle: 'buzz', matchLook: true };

export class FireBrigade {
  constructor(game) {
    this.game = game;
    this.unit = null;
    this.calls = [];
    this.cd = 10;
    game.events.on('vehicleExploded', (v) => {
      if (game.interior || v.isBoat || !(v.wreckFire > 0)) return;
      if (dist(v.x, v.z, game.player.x, game.player.z) > 120) return;
      this.calls.push(v);
    });
  }

  update(dt) {
    const g = this.game;
    this.calls = this.calls.filter((v) => !v.removed && v.wreckFire > 0);
    this.cd -= dt;
    if (!this.unit) {
      if (this.calls.length && this.cd <= 0 && !g.interior) {
        const w = this.calls[0];
        w.callT = (w.callT || 0) + dt;
        if (w.callT > 5) {
          const v = spawnUnit(g, 'pompiers', 0xb3121b, w, kerbOf(g, w), () => ({ ...FIREFIGHTER }), 2);
          if (!v) { this.cd = 5; return; }
          v.rescue = true;
          for (const c of v.crew) c.firefighter = true;
          this.unit = { v, wreck: w, phase: 'drive', t: 0, crew: v.crew.slice() };
        }
      }
      return;
    }
    const u = this.unit, v = u.v, pl = g.player;
    u.t += dt;
    if (v.removed || v.dead || u.crew.some((m) => m.dead || m.removed || m.rag) || (u.phase === 'drive' && (v.driver === 'player' || !v.ai))) {
      this.why = [v.removed, v.dead, u.crew.map((m) => [m.dead, m.removed, !!m.rag]), v.driver === 'player', !v.ai];
      this.abandon(u); return;
    }
    if (u.phase === 'drive') {
      let w = u.wreck;
      if (w.removed || !(w.wreckFire > 0)) u.wreck = w = this.calls.find((o) => o !== w) || null;
      if (!w) { this.leave(u); return; }
      const d = dist(v.x, v.z, w.x, w.z);
      if ((v.ai.pathT || 0) <= 0) v.ai.target = kerbOf(g, w) || { x: w.x, z: w.z };
      const dp = dist(v.x, v.z, pl.x, pl.z);
      if (noProgress(u, d, dt) && d > 30 && dp > 45 && !g.traffic.inView(v, dp)) rerouteUnit(g, v, w);
      if (u.t > 75 && dp > 120) { this.abandon(u); return; }
      v.ai.cruise = d < 45 ? Math.max(5, d * 0.35) : 17;
      // Stops short of the flames.
      if (d < 14 + v.speed * 0.5 || (d < 26 && v.speed < 0.6 && u.t > 20)) {
        v.ai.mode = 'stop';
        if (v.speed < 0.8) {
          let side = 1;
          for (const m of u.crew) {
            const p = v.doorPoint(side);
            if (!g.grid.blocked(p.x, p.z)) { m.x = p.x; m.z = p.z; }
            m.inVehicle = null; m.state = 'wander';
            m.job = { wreck: w, phase: 'go', t: 0, side };
            m.brain = firefighterBrain;
            side = -side;
          }
          v.crew = []; v.driver = null;
          u.phase = 'fight';
        }
      }
    } else if (u.phase === 'fight') {
      if (u.crew.every((m) => m.job && m.job.done)) {
        const next = this.calls.find((o) => o !== u.wreck && dist(o.x, o.z, v.x, v.z) < 40);
        if (next) { u.wreck = next; for (const m of u.crew) m.job = { wreck: next, phase: 'go', t: 0, side: m.job.side }; }
        else { u.phase = 'back'; for (const m of u.crew) m.job = { back: true, t: 0, side: m.job.side }; }
      }
    } else if (u.phase === 'back') {
      if (u.crew.every((m) => m.job && m.job.inside)) this.leave(u);
    } else if (u.phase === 'leave') {
      if (dist(v.x, v.z, pl.x, pl.z) > 140 || u.t > 90) {
        for (const m of u.crew) { m.inVehicle = null; m.remove(); }
        g.removeVehicle(v);
        this.unit = null; this.cd = 20;
      }
    }
  }

  leave(u) {
    const v = u.v;
    u.phase = 'leave'; u.t = 0;
    v.siren = false;
    v.crew = u.crew.slice();
    for (const m of u.crew) { m.brain = null; m.job = null; m.inVehicle = v; m.sync(); }
    v.driver = u.crew[0];
    if (!v.ai) v.ai = new Driver(v);
    v.ai.mode = 'stop'; v.ai.departT = 1.5; v.ai.target = null;
  }

  abandon(u) {
    for (const m of u.crew) {
      if (m.removed) continue;
      m.brain = null; m.job = null; m.persistent = false;
      if (!m.dead && !m.inVehicle) { m.state = 'flee'; m.threat = { x: this.game.player.x, z: this.game.player.z }; m.timer = 10; }
    }
    if (u.v.driver && u.v.driver !== 'player' && !u.v.driver.dead) { u.v.siren = false; if (u.v.ai) u.v.ai.mode = 'cruise'; }
    this.unit = null; this.cd = 40;
  }
}

// A firefighter: up to the wreck, hose on it until the fire is out.
function firefighterBrain(p, dt) {
  const g = p.game, j = p.job;
  if (!j) { p.brain = null; return; }
  j.t += dt;
  if (j.back) {
    const v = p.unit, door = v.doorPoint(j.side || 1);
    if (walkTo(p, door.x, door.z, dt, 0.7) || j.t > 25) { j.inside = true; p.anim = 'idle'; p.speed = 0; }
    return;
  }
  const w = j.wreck;
  if (!w || w.removed || !(w.wreckFire > 0)) {
    if (j.phase === 'spray' && w && !w.removed && !w.steamed) {
      w.steamed = true; // a last cloud of steam as it goes out
      for (let i = 0; i < 8; i++) g.effects.smoke(new THREE.Vector3(w.x + rand.range(-1, 1), 1, w.z + rand.range(-1, 1)), 0.85, 1.2);
    }
    j.done = true; p.anim = 'idle'; p.speed = 0; return;
  }
  if (j.phase === 'go') {
    // 4.5 m off, on his side of the van, upwind of nothing in particular.
    if (!j.spot) {
      const a0 = Math.atan2(p.x - w.x, p.z - w.z);
      for (const da of [0.5 * j.side, -0.5 * j.side, 1.2 * j.side, -1.2 * j.side, Math.PI]) {
        const x = w.x + Math.sin(a0 + da) * 4.5, z = w.z + Math.cos(a0 + da) * 4.5;
        if (!g.grid.blocked(x, z)) { j.spot = { x, z }; break; }
      }
      if (!j.spot) j.spot = { x: p.x, z: p.z };
    }
    if (walkTo(p, j.spot.x, j.spot.z, dt, 0.5, 2.8) || j.t > 25) { j.phase = 'spray'; j.t = 0; j.acc = 0; }
    return;
  }
  // Spraying: arms out, the jet arcing onto the flames.
  p.speed = 0; p.anim = 'aim'; p.h.gun.visible = false;
  p.heading = dampAngle(p.heading, Math.atan2(w.x - p.x, w.z - p.z), 6, dt);
  w.wreckFire -= dt * 4.5;
  if (dist(p.x, p.z, g.player.x, g.player.z) < 90) {
    j.acc += dt * 26;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    while (j.acc >= 1) { j.acc--; g.effects.jet(new THREE.Vector3(p.x + fx * 0.6, 1.25, p.z + fz * 0.6), fx, fz, dist(p.x, p.z, w.x, w.z)); }
  }
  // Molotov flames on the ground nearby go out too.
  for (const f of g.combat.fires) if (dist(f.x, f.z, w.x, w.z) < 8) f.life -= dt * 3;
}
