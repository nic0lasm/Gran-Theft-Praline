// Roadside checks: now and then, near the player and with no chase on, a
// police car slips in behind a car in the traffic, lights on (no siren),
// and pulls it over: right indicator, to the kerb, hazards. An officer
// walks up to the driver's window and talks for a while; mostly a « bonne
// route », sometimes a fine, now and then the driver floors it and the
// police car gives chase, siren wailing. Any crime of the player's on the
// way hands the crew over to the police proper.
// Some stops turn into a chase: the car floors it instead of pulling
// over (or a car thief is spotted driving off), the siren wails, the
// police car stays on its tail; once it stops (crashed, boxed in) the
// driver bails out and is run down on foot.

import { Vehicle } from '../entities/vehicle.js';
import { Driver } from './traffic.js';
import { Ped } from './peds.js';
import { leaveCar } from './roadRage.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';

function walkTo(p, x, z, dt, near, speed = 1.6) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = speed; p.anim = speed > 2.2 ? 'run' : 'walk';
  p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(x - p.x, z - p.z), true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// The officer on foot: to the window, a talk, back to the car.
function stopBrain(p, dt) {
  const g = p.game, S = g.trafficStop.s;
  if (!S || S.cop !== p) { p.brain = null; return; }
  const car = S.car;
  if (S.phase === 'walk') {
    const w = car.doorPoint(1);
    // (by the window, a little behind the door, facing it)
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const tx = w.x - fx * 0.35, tz = w.z - fz * 0.35;
    if (walkTo(p, tx, tz, dt, 0.4) || S.t > 25) { S.phase = 'talk'; S.t = 0; S.dur = rand.range(10, 16); S.lineT = 0.4; }
    return;
  }
  if (S.phase === 'talk') {
    p.speed = 0; p.anim = 'talk';
    p.heading = dampAngle(p.heading, Math.atan2(car.x - p.x, car.z - p.z), 5, dt);
    return;
  }
  if (S.phase === 'foot') {
    // After him, flat out; within reach, a tackle.
    const r = S.runner;
    if (r.rag || r.fly) return;
    // (a second to react)
    if (S.t < 1.1) { p.speed = 0; p.anim = 'idle'; p.heading = dampAngle(p.heading, Math.atan2(r.x - p.x, r.z - p.z), 6, dt); return; }
    if (walkTo(p, r.x, r.z, dt, 1.05, 5.3)) {
      const l = dist(p.x, p.z, r.x, r.z) || 1;
      r.fly = { vx: (r.x - p.x) / l * 3.4, vz: (r.z - p.z) / l * 3.4, vy: 0.5, spin: 2.2 };
      r.ko = rand.range(5, 7);
      g.audio.punch();
      S.phase = 'cuff'; S.t = 0;
      if (g.speech) g.speech.say(p, 'stopGotYou', { force: true });
    }
    return;
  }
  if (S.phase === 'cuff') {
    // Down on one knee over him, the cuffs on.
    const r = S.runner;
    if (dist(p.x, p.z, r.x, r.z) > 1.1) { walkTo(p, r.x, r.z, dt, 0.9, 2); return; }
    p.speed = 0; p.anim = 'kneel';
    p.heading = dampAngle(p.heading, Math.atan2(r.x - p.x, r.z - p.z), 6, dt);
    return;
  }
  if (S.phase === 'escort') {
    // Walking him to the car, a hand on his arm.
    const r = S.runner;
    const fx = Math.sin(r.heading), fz = Math.cos(r.heading);
    walkTo(p, r.x - fx * 0.7 + Math.cos(r.heading) * 0.3, r.z - fz * 0.7 - Math.sin(r.heading) * 0.3, dt, 0.25, 1.4);
    return;
  }
  if (S.phase === 'back') {
    const door = S.v.doorPoint(1);
    if (walkTo(p, door.x, door.z, dt, 0.8, 1.6) || S.t > 30) {
      p.brain = null; p.speed = 0;
      p.inVehicle = S.v; S.v.crew.unshift(p); S.v.driver = p; p.sync();
      if (S.v.doors) S.v.closeDoors();
      S.cop = null;
    }
  }
}

// Follow mode drives straight for its target, whatever is in the way: the
// speed it may keep for what is ahead (cars, people, walls).
function roomAhead(g, v) {
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  let room = g.grid.rayDistance(v.x, v.z, fx, fz, 25, 1) - v.halfL;
  for (const o of g.vehicles) {
    if (o === v) continue;
    const dx = o.x - v.x, dz = o.z - v.z;
    if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
    const al = dx * fx + dz * fz;
    if (al < 0 || al > 30 || Math.abs(dx * fz - dz * fx) > o.halfW + v.halfW + 0.4) continue;
    room = Math.min(room, al - v.halfL - o.halfL);
  }
  for (const p of g.peds.list) {
    if (p.dead || p.inVehicle) continue;
    const dx = p.x - v.x, dz = p.z - v.z;
    if (Math.abs(dx) > 25 || Math.abs(dz) > 25) continue;
    const al = dx * fx + dz * fz;
    if (al < 0 || al > 25 || Math.abs(dx * fz - dz * fx) > v.halfW + 0.6) continue;
    room = Math.min(room, al - v.halfL);
  }
  return Math.max(0, (room - 2) * 0.8);
}

// The driver who ran, caught: to the police car's back door.
function runnerBrain(p, dt) {
  const g = p.game, S = g.trafficStop.s;
  if (!S || S.runner !== p) { p.brain = null; return; }
  if (S.phase === 'foot' || S.phase === 'bail') {
    // Running for it, away from the officer (or the police car), tiring.
    const c = S.cop || S.v;
    p.speed = Math.max(3.7, 4.9 - S.t * 0.09); p.anim = 'run';
    const away = Math.atan2(p.x - c.x, p.z - c.z);
    p.heading = dampAngle(p.heading, p.steerFree(away, true, 2), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + Math.PI / 2, true);
    return;
  }
  if (S.phase !== 'escort') { p.speed = 0; p.anim = 'idle'; return; }
  const door = S.v.doorPoint(1);
  if (walkTo(p, door.x, door.z, dt, 1.0, 1.7) || S.t > 40) {
    p.brain = null; p.speed = 0;
    p.inVehicle = S.v; S.v.crew.push(p); p.sync();
    S.runner = null; S.phase = 'back'; S.t = 0;
  }
}

export class TrafficStop {
  constructor(game) {
    this.game = game;
    this.s = null;
    this.cd = rand.range(40, 80);
  }

  reset() {
    if (this.s) this.dispose(this.s);
    this.s = null;
    this.cd = rand.range(40, 80);
  }

  update(dt) {
    const g = this.game;
    if (this.s) { this.tick(this.s, dt); return; }
    if ((this.cd -= dt) > 0) return;
    this.cd = rand.range(15, 30); // (try again soon if nothing fits)
    if (g.interior || g.police.wanted > 0 || g.police.units.length) return;
    if (this.start()) this.cd = rand.range(70, 140);
  }

  // A car to pull over, and room on the road behind it for the police.
  start() {
    const g = this.game, pl = g.player, grid = g.grid;
    const per = g.world.bellecour && g.world.bellecour.perimeter;
    const cars = [];
    for (const v of g.vehicles) {
      const ai = v.ai;
      if (!ai || ai.mode !== 'cruise' || !v.driver || v.driver === 'player' || v.driver.dead || v.police || v.rescue || v.mission || v.isBoat) continue;
      if (v.def.bus || v.def.cycle || v.type === 'taxi' || v.hailed || v.delivery || ai.passing || ai.pullOver || v.speed < 4) continue;
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (d < 30 || d > 85 || (per && per.active && per.inside(v.x, v.z))) continue;
      cars.push(v);
    }
    // (the ones the player can see first)
    cars.sort((a, b) => (g.traffic.inView(b, dist(b.x, b.z, pl.x, pl.z)) ? 1 : 0) - (g.traffic.inView(a, dist(a.x, a.z, pl.x, pl.z)) ? 1 : 0));
    for (let i = 0; i < cars.length && i < 6; i++) if (this.spawnBehind(cars[i], false)) return true;
    return false;
  }

  // A car thief driving off (encounters.js): a police car comes after him.
  chase(car) {
    if (this.s || !car || car.removed || car.dead || !car.ai || !car.driver || car.driver === 'player') return false;
    if (!this.spawnBehind(car, true, [34, 44, 54])) return false;
    return true;
  }

  spawnBehind(car, chase, backs = [26, 34, 42]) {
    const g = this.game, pl = g.player, grid = g.grid;
    {
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      for (const back of backs) {
        const x = car.x - fx * back, z = car.z - fz * back;
        if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 1.5) continue;
        // (it must not pop up in plain sight)
        const dp = dist(x, z, pl.x, pl.z);
        if (dp < 25 || (dp < 70 && g.traffic.inView({ x, z }, dp))) continue;
        if (g.vehicles.some((o) => dist(o.x, o.z, x, z) < 8)) continue;
        if (!grid.clearPath(x, z, car.x, car.z, 1.1)) continue;
        const v = new Vehicle('police', x, z, car.heading);
        if (v.samplePoints().some((p) => grid.blocked(p.x, p.z))) continue;
        v.police = true; v.stopUnit = true;
        v.siren = true; // (lights only: the siren sound is the chases')
        v.ai = new Driver(v, { mode: 'follow', cruise: car.speed + 6 });
        v.ai.target = { x: car.x, z: car.z };
        v.crew = [];
        for (let k = 0; k < 2; k++) {
          const c = new Ped(g, x, z, { cop: true, persistent: true });
          c.inVehicle = v; c.unit = v; c.stopCrew = true;
          g.peds.list.push(c);
          v.crew.push(c);
        }
        v.driver = v.crew[0];
        g.addVehicle(v);
        this.s = { v, car, driver: car.driver, phase: 'tail', t: 0, cop: null, outcome: null, chase: false, stillT: 0 };
        // (now and then a car that has something to hide floors it)
        if (chase || rand() < 0.14) this.s.goChase = chase ? 0.01 : rand.range(4, 9);
        return true;
      }
    }
    return false;
  }

  // The chase is on: siren, the car fleeing, the police car on its tail.
  startChase(S) {
    const g = this.game, car = S.car, v = S.v;
    S.chase = true; S.t = 0; S.goChase = 0;
    v.stopChase = true; v.siren = true;
    if (car.ai) { car.ai.pullOver = null; car.ai.pulled = false; car.ai.mode = 'panic'; car.ai.cruise = Math.max(car.ai.cruise || 0, 12); car.ai.departT = 0; }
    if (g.speech) g.speech.say(S.driver, 'chaseGo', { cd: 2 });
    const pl = g.player;
    if (dist(car.x, car.z, pl.x, pl.z) < 90) g.hud.toast('Course-poursuite : la police prend une voiture en chasse.');
  }

  chaseTick(S, dt) {
    const g = this.game, pl = g.player, v = S.v, car = S.car;
    const d = dist(v.x, v.z, car.x, car.z);
    // Bailing out: stopped for good (crashed, boxed in), or out already.
    const dr = S.driver;
    const out = !dr || dr.dead || dr.removed || dr.inVehicle !== car;
    if (!out && car.speed < 1 && d < 30) S.stillT += dt; else S.stillT = 0;
    if (out || S.stillT > 2.2 || car.dead) {
      let r = null;
      if (!out) r = leaveCar(g, car, 'flee', { x: v.x, z: v.z });
      else if (dr && !dr.dead && !dr.removed && !dr.inVehicle) r = dr;
      car.parked = true;
      if (!r) { this.end(S); return; }
      r.persistent = true; r.stopRunner = true; r.brain = runnerBrain; r.state = 'wander';
      S.runner = r; S.ran = true; S.phase = 'bail'; S.t = 0;
      v.ai.mode = 'stop'; v.ai.departT = 0;
      return;
    }
    // On its tail: a little ahead of where it is going, as fast as it
    // takes, but not into the back of the traffic.
    const lead = Math.min(1, d / 25);
    v.ai.mode = 'follow';
    v.ai.target = { x: car.x + car.vx * 0.6 * lead, z: car.z + car.vz * 0.6 * lead };
    v.ai.cruise = Math.max(4, Math.min(car.speed + 7, 24, car.speed + (d - 8) * 0.8));
    v.ai.cruise = Math.min(v.ai.cruise, roomAhead(g, v) + 5);
    v.ai.drive(dt, g);
    // (lost: too far from the player for the traffic to be driven)
    if (S.t > 150 || dist(car.x, car.z, pl.x, pl.z) > 140 || d > 120) {
      if (g.speech && d > 60) g.hud.toast('La voiture en fuite a semé la police.');
      this.end(S);
    }
  }

  tick(S, dt) {
    const g = this.game, pl = g.player, v = S.v, car = S.car;
    S.t += dt;
    // A crime of the player's, the crew hurt, the cars taken or wrecked: the
    // police proper take over, or the scene just ends.
    const crewHurt = [...v.crew, S.cop].some((c) => c && (c.dead || c.rag || c.removed));
    if (g.police.wanted > 0 || crewHurt) { this.handOver(S); return; }
    if (S.chase && S.phase === 'tail') {
      if (v.removed || v.dead || v.driver === 'player') { this.end(S); return; }
      if (car.removed) { this.end(S); return; }
      this.chaseTick(S, dt);
      return;
    }
    if (S.phase === 'bail') {
      // The police car pulls up; an officer out after him.
      if (v.removed || v.dead || v.driver === 'player') { this.end(S); return; }
      v.ai.drive(dt, g);
      if (v.speed > 0.6 && S.t < 3) return;
      const c = v.crew.shift();
      v.driver = v.crew[0] || null;
      const p = v.doorPoint(1);
      c.inVehicle = null;
      if (!g.grid.blocked(p.x, p.z)) { c.x = p.x; c.z = p.z; }
      c.heading = c.vh = v.heading;
      if (v.doors) v.openDoor(1, true, 1.1);
      c.state = 'wander'; c.brain = stopBrain;
      S.cop = c; S.phase = 'foot'; S.t = 0.6;
      if (g.speech) g.speech.say(c, 'stopFlee', { force: true });
      return;
    }
    if (S.goChase > 0 && S.phase === 'tail' && (S.goChase -= dt) <= 0) { this.startChase(S); return; }
    if (v.removed || v.dead || v.driver === 'player' || (!S.ran && (car.removed || car.dead || car.driver === 'player' || !car.driver || car.driver.dead))) { this.end(S); return; }
    if (S.runner && (S.runner.removed || S.runner.dead)) { S.runner = null; S.phase = 'back'; S.t = 0; }
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const d = dist(v.x, v.z, car.x, car.z);
    if (S.phase === 'tail') {
      // Up behind it, then the lights in its mirror.
      // (closing the gap, then holding about 10 m: never into it)
      const gap = car.halfL + v.halfL + 3.5;
      if (d < gap) { v.ai.mode = 'stop'; v.ai.departT = 0; }
      else {
        v.ai.mode = 'follow';
        v.ai.cruise = Math.max(0.5, Math.min(car.speed + 5, 18, car.speed + (d - 10) * 0.6));
        v.ai.target = { x: car.x - fx * 6, z: car.z - fz * 6 };
        v.ai.cruise = Math.min(v.ai.cruise, roomAhead(g, v) + 0.3);
      }
      v.ai.drive(dt, g);
      if (d < 15 && !car.ai.pullOver) car.ai.pullOver = { v: Math.max(car.speed, 3) };
      // (held up in a queue with the lights behind it: it stays put there)
      if (car.ai.pullOver && car.speed < 0.5 && (S.pullT = (S.pullT || 0) + dt) > 6) { car.ai.mode = 'stop'; car.ai.departT = 0; car.ai.pulled = true; }
      if (car.ai.mode === 'stop' && car.ai.pulled) { S.phase = 'park'; S.t = 0; }
      // (out where the traffic is no longer driven: called off)
      if (S.t > 60 || dist(car.x, car.z, pl.x, pl.z) > 115) { this.end(S); return; }
      return;
    }
    if (S.phase === 'park') {
      const tx = car.x - fx * (car.halfL + v.halfL + 1.6), tz = car.z - fz * (car.halfL + v.halfL + 1.6);
      const dp = dist(v.x, v.z, tx, tz);
      const gap = car.halfL + v.halfL + 1.2;
      if (dp > 1.6 && S.t < 8 && !(S.t > 3 && dp < 3) && d > gap) {
        v.ai.mode = 'follow'; v.ai.cruise = Math.max(1.2, Math.min(dp * 0.6, (d - gap) * 0.8)); v.ai.target = { x: tx, z: tz };
        v.ai.cruise = Math.min(v.ai.cruise, roomAhead(g, v) + 0.3);
        v.ai.drive(dt, g);
        return;
      }
      v.ai.mode = 'stop'; v.ai.departT = 0; v.ai.drive(dt, g);
      if (v.speed > 0.5) return;
      // The driver gets out (road side, the same as the window) and walks up.
      const c = v.crew.shift();
      v.driver = v.crew[0] || null;
      const p = v.doorPoint(1);
      c.inVehicle = null;
      if (!g.grid.blocked(p.x, p.z)) { c.x = p.x; c.z = p.z; }
      c.heading = c.vh = v.heading;
      if (v.doors) v.openDoor(1, true, 1.1);
      c.state = 'wander'; c.brain = stopBrain;
      S.cop = c; S.phase = 'walk'; S.t = 0;
      return;
    }
    v.ai.drive(dt, g);
    if (S.phase === 'walk') return; // (the brain does it)
    if (S.phase === 'talk') {
      const sp = g.speech;
      if ((S.lineT -= dt) <= 0 && sp) {
        S.lineN = (S.lineN || 0) + 1;
        S.lineT = rand.range(3, 4.5);
        if (S.lineN === 1) sp.say(S.cop, 'stopHello', { force: true });
        else if (S.lineN === 2) sp.say(S.driver, 'stopDriver', { force: true });
        else if (S.lineN === 3) sp.say(S.cop, 'stopAsk', { force: true });
      }
      // Now and then the driver had something to hide.
      if (!S.outcome) S.outcome = rand() < 0.12 ? 'flee' : rand() < 0.3 ? 'fine' : 'ok';
      if (S.outcome === 'flee' && S.t > 5) {
        // The door flies open and he legs it; the officer after him.
        const r = leaveCar(g, car, 'flee', { x: S.cop.x, z: S.cop.z });
        if (r) {
          r.persistent = true; r.stopRunner = true; r.brain = runnerBrain; r.state = 'wander';
          S.runner = r; S.ran = true; S.phase = 'foot'; S.t = 0;
          if (sp) sp.say(S.cop, 'stopFlee', { force: true });
          car.parked = true;
          return;
        }
        S.outcome = 'ok';
      }
      if (S.t > S.dur) {
        if (sp) sp.say(S.cop, S.outcome === 'fine' ? 'stopFine' : 'stopBye', { force: true });
        S.phase = 'back'; S.t = 0;
      }
      return;
    }
    if (S.phase === 'back') {
      if (S.cop) return; // (still walking back)
      if (!S.released) {
        S.released = true;
        if (car.ai) { car.ai.pullOver = null; car.ai.pulled = false; car.ai.mode = 'stop'; car.ai.departT = rand.range(1.5, 3); }
        S.t = 0;
      }
      if (S.t > 4) { v.siren = false; v.ai.mode = 'stop'; v.ai.departT = 1; S.phase = 'leave'; S.t = 0; }
      return;
    }
    if (S.phase === 'foot') {
      const r = S.runner;
      if (S.t > 35 || dist(r.x, r.z, S.cop.x, S.cop.z) > 50) {
        // (got away)
        r.persistent = false; r.stopRunner = false; r.brain = null; r.state = 'flee'; r.threat = { x: S.cop.x, z: S.cop.z }; r.timer = 6; S.runner = null;
        S.phase = 'back'; S.t = 0;
      }
      return;
    }
    if (S.phase === 'cuff') {
      const r = S.runner;
      if (S.t > 6 && !r.rag && !r.fly && !r.getup && !(r.ko > 0)) {
        if (g.speech) g.speech.say(r, 'stopGiveUp', { force: true });
        S.phase = 'escort'; S.t = 0;
      }
      return;
    }
    if (S.phase === 'escort') return; // (the runner's brain ends it)
    if (S.phase === 'leave') {
      const dp = dist(v.x, v.z, pl.x, pl.z);
      if (dp > 130 || (S.t > 90 && !g.traffic.inView(v, dp))) this.dispose(S);
    }
  }

  // The player turned it into something else: the police proper.
  handOver(S) {
    const g = this.game, P = g.police, v = S.v;
    if (S.car && S.car.ai) { S.car.ai.pullOver = null; S.car.ai.pulled = false; if (S.car.ai.mode === 'stop') S.car.ai.departT = 0.5; }
    const all = [...v.crew];
    if (S.cop) all.push(S.cop);
    if (S.runner) { S.runner.brain = null; S.runner.persistent = false; S.runner.stopRunner = false; if (!S.runner.inVehicle) { S.runner.state = 'flee'; S.runner.threat = { x: S.runner.x + 1, z: S.runner.z }; S.runner.timer = 8; } }
    for (const c of all) { c.persistent = false; c.stopCrew = false; }
    // (with no crime of his, they just go: back to the car and away)
    const calm = P.wanted === 0;
    if (S.cop && !S.cop.removed) { S.cop.brain = null; S.cop.state = 'chase'; S.cop.leaving = calm; P.cops.push(S.cop); }
    v.stopUnit = false; v.stopChase = false;
    if (!v.removed && !v.dead) {
      if (!v.crew.length) { v.dismounted = true; v.driver = null; }
      if (calm && v.ai) { v.ai.mode = 'cruise'; v.siren = false; v.leaving = true; }
      P.units.push(v);
    }
    this.s = null;
  }

  // All over: the car drives off out of sight, the crew with it.
  end(S) {
    const g = this.game;
    if (S.car && S.car.ai && S.car.ai.pullOver) { S.car.ai.pullOver = null; S.car.ai.pulled = false; if (S.car.ai.mode === 'stop') S.car.ai.departT = 1; }
    const pl = g.player, v = S.v;
    if (dist(v.x, v.z, pl.x, pl.z) > 60 || v.removed || v.dead || v.driver === 'player') this.dispose(S);
    else {
      // (in sight: it drives away and goes when far)
      v.siren = false; v.stopChase = false;
      if (v.driver && v.driver !== 'player' && v.ai) { v.ai.mode = 'cruise'; S.phase = 'leave'; S.t = 0; S.ending = true; this.s = S; return; }
      this.dispose(S);
    }
    this.s = null;
  }

  dispose(S) {
    const g = this.game, v = S.v;
    const crew = [...(v.crew || [])];
    if (S.cop) crew.push(S.cop);
    if (S.runner && !S.runner.removed) { S.runner.brain = null; S.runner.persistent = false; S.runner.stopRunner = false; }
    for (const c of crew) if (!c.removed && (c.inVehicle === v || c.stopCrew)) c.remove();
    if (!v.removed && v.driver !== 'player') g.removeVehicle(v);
    this.s = null;
  }
}
