// Traffic: AI drivers that keep to the right of the carriageway, pick a
// branch at junctions, stop at red lights, brake for cars and people, and
// panic under fire.
// Parked cars line the wider streets, ready to be stolen.

import { Vehicle, VEHICLE_TYPES, fitsAt } from '../entities/vehicle.js';
import { Ped } from './peds.js';
import { T } from '../world/grid.js';
import { rand, wrapAngle, clamp, dist } from '../util.js';
import { laneFor, wayAllowed } from '../world/bellecourLanes.js';
import { WEATHER } from './weather.js';
import { leaveCar, ownerBrain, argueBrain, courierBrain } from './roadRage.js';
import { laneEdge } from './parkedCars.js';
import { oneWayOf, wayOk } from '../world/oneWay.js';

const TRAFFIC_TYPES = ['citadine', 'citadine', 'berline', 'berline', 'berline', 'utilitaire', 'taxi', 'sportive', 'scooter', 'moto', 'velo', 'velov', 'trottinette'];

// Traffic lights in 32 m buckets, built once from the street furniture.
const SIG_CELL = 32;
const sigIndex = new WeakMap();
function signalsNear(furniture, x, z) {
  let idx = sigIndex.get(furniture);
  if (!idx) {
    idx = new Map();
    (furniture.items.signal || []).forEach((s, i) => {
      const k = Math.floor(s.x / SIG_CELL) + ',' + Math.floor(s.z / SIG_CELL);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(i);
    });
    sigIndex.set(furniture, idx);
  }
  const out = [], cx = Math.floor(x / SIG_CELL), cz = Math.floor(z / SIG_CELL);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const l = idx.get((cx + i) + ',' + (cz + j)); if (l) out.push(...l); }
  return out;
}

// Reactive road driver shared by traffic, police and mission vehicles.
// The nearest car or person in a driver's way (drive()): in a shared
// object, not a closure with its variables, which made garbage on every
// call for every car on the move.
const AHEAD = { d: Infinity, o: null, v: null, fx: 0, fz: 0, skip: null };
function aheadCheck(x, z, w, obj, ext) {
  const A = AHEAD;
  if (obj === A.skip) return;
  const dx = x - A.v.x, dz = z - A.v.z;
  const along = dx * A.fx + dz * A.fz;
  if (along < 0 || along > 16 + ext) return;
  const lat = Math.abs(dx * A.fz - dz * A.fx);
  if (lat < w && along < A.d) { A.d = along; A.o = obj; }
}

export class Driver {
  constructor(vehicle, opts = {}) {
    this.v = vehicle;
    this.cruise = opts.cruise ?? rand.range(9, 12.5);
    this.mode = opts.mode || 'cruise'; // cruise | panic | flee | follow | stop
    this.turnBias = 0;
    this.biasT = 0;
    this.stuckT = 0;
    this.reverseT = 0;
    this.hornCd = 0;
    this.path = null;
    this.pathT = 0;
    this.target = null;
    this.redT = 0; // waiting at a red light
    this.goT = 0; // reaction time once it turns green
    this.stopAt = null; // bus: the shelter it is serving
    this.dwellT = 0;
    this.lastStop = null;
    this.lanePick = rand(); // which lane, where a street has several
  }

  // The player's horn behind this car (see TrafficSystem.honked).
  hooted(game, n) {
    const v = this.v, red = this.redT > 0;
    if (this.mode !== 'cruise') return;
    if (red && this.goT > 0 && !(this.redLightAhead(game, Math.sin(v.heading), Math.cos(v.heading)) < Infinity)) { this.goT = 0; this.hurryT = 3; } // (green, dozing: off it goes)
    else if (v.speed > 2.5) this.hurryT = 4;
    if (!(this.replyT > 0) && rand() < (n >= 2 ? 0.7 : 0.4)) { this.replyT = rand.range(0.4, 0.9); this.replyN = n; }
  }

  answerHoot(game) {
    const v = this.v, d = v.driver, pl = game.player;
    if (!d || d === 'player' || d.dead || d.inVehicle !== v) return;
    const dp = dist(v.x, v.z, pl.x, pl.z);
    if (dp > 45) return;
    // Hooted three times, stopped nose to tail: a hothead gets out.
    if (this.replyN >= 3 && v.speed < 0.5 && pl.vehicle && pl.vehicle.speed < 1 && dp < 14 && d.bold && !(d.outfit && d.outfit.female) && !v.def.bike && !v.def.bus && !v.crew?.length && rand() < 0.55) {
      const p = leaveCar(game, v, 'rage');
      if (p) { v.parked = true; v.blink = 0; return; }
    }
    const k = 0.1 * (1 - dp / 45), f = v.def.van || v.def.bus ? 0.8 : v.def.bike ? 1.3 : 1;
    game.audio.tone(392 * f, 0.22, k, 'square'); game.audio.tone(311 * f, 0.22, k * 0.8, 'square');
    if (this.replyN >= 2 || rand() < 0.5) game.audio.tone(392 * f, 0.5, k, 'square', 0.3);
    d.h.gestT = rand.range(1.6, 2.4); d.h.gestK = rand() < 0.5 ? 'fist' : 'wave';
    d.x = v.x; d.z = v.z;
    if (game.speech) game.speech.say(d, 'hootBack', { cd: 4, force: this.replyN >= 2 });
    pl.glanceAt(v.x, v.z, 1.6);
  }

  // Bus: the next shelter on the right within 30 m, and how far the bus can
  // still roll to bring its front door level with it.
  busStopAhead(game, fx, fz) {
    const v = this.v, list = game.world.furniture && game.world.furniture.shelters;
    if (!list) return null;
    const rx = -fz, rz = fx;
    for (const s of list) {
      if (s === this.lastStop) continue;
      const dx = s.x - v.x, dz = s.z - v.z;
      const along = dx * fx + dz * fz, side = dx * rx + dz * rz;
      if (along < v.halfL - 3 || along > v.halfL + 30 || side < 2 || side > 9) continue;
      if (Math.sin(s.ry) * rx + Math.cos(s.ry) * rz > -0.7) continue;
      return { s, room: along - (v.halfL - 1.1) };
    }
    return null;
  }

  // Distance to a red (or amber, with room to stop) light ahead, or
  // Infinity. A light is for this car when its lamps face it.
  redLightAhead(game, fx, fz) {
    const v = this.v, fur = game.world.furniture;
    if (!fur || !fur.signalState) return Math.min(game.tram && game.tram.trams.length ? game.tram.stopLine(v, fx, fz) : Infinity, game.bollards ? game.bollards.stopLine(v, fx, fz) : Infinity);
    let best = Infinity;
    for (const i of signalsNear(fur, v.x, v.z)) {
      const s = fur.items.signal[i];
      const dx = s.x - v.x, dz = s.z - v.z;
      const along = dx * fx + dz * fz;
      if (along < v.halfL + 3 || along > 28) continue;
      if (Math.abs(dx * fz - dz * fx) > 10) continue;
      if (Math.sin(s.ry) * fx + Math.cos(s.ry) * fz > -0.7) continue;
      const st = fur.signalState(i);
      if (st === 2) continue;
      // Amber: stop only with room to do so.
      if (st === 1 && along - v.halfL < 4 + v.speed * 0.6) continue;
      if (along < best) best = along;
    }
    // A tram about to cross (systems/tram.js): wait before the rails.
    if (game.tram && game.tram.trams.length) best = Math.min(best, game.tram.stopLine(v, fx, fz));
    // A retractable bollard up across the way (systems/bollards.js).
    if (game.bollards) best = Math.min(best, game.bollards.stopLine(v, fx, fz));
    return best;
  }

  // Desired heading from feelers on the road mask. Round Bellecour (the
  // world's lane streets) a cruising driver stays out of one-way streets
  // the wrong way and keeps to a lane.
  roadHeading(grid, roadOnly = true, world = null) {
    const v = this.v;
    const onRoad = (t) => (roadOnly ? t !== T.ROAD : grid.constructor.blocks(t));
    let best = v.heading, bestScore = -Infinity;
    const right = this.mode === 'cruise' || this.mode === 'follow';
    const lanes = world && world.lanes && this.mode === 'cruise' && !this.rush ? world : null;
    const tw = this.toward;
    const bus = !!v.def.bus, cyc = !!v.def.cycle;
    // (the real one-way streets, everywhere: world/oneWay.js)
    const ow = this.mode === 'cruise' && !this.rush ? oneWayOf(grid) : null;
    const gates = this.mode === 'cruise' && !this.rush && world && world.grid === grid ? world.bollards : null;
    for (let k = -6; k <= 6; k++) {
      const off = k * 0.2;
      const a = v.heading + off;
      const dx = Math.sin(a), dz = Math.cos(a);
      const d = grid.rayDistance(v.x, v.z, dx, dz, 28, 1, onRoad);
      let score = d - Math.abs(off) * 6 + this.turnBias * off * 10;
      // (a destination: the ray nearest its way wins, see systems/partner.js)
      if (tw != null) score -= Math.abs(wrapAngle(a - tw)) * 9;
      if (d >= 27 && Math.abs(off) > 0.9) score += this.turnBias !== 0 && Math.sign(off) === Math.sign(this.turnBias) ? 12 : 0;
      if (lanes || ow) {
        const L = clamp(d, 4, 12);
        if ((lanes && !wayAllowed(lanes, v.x + dx * L, v.z + dz * L, dx, dz, bus)) || !wayOk(ow, v.x + dx * L, v.z + dz * L, dx, dz, bus, cyc)) score -= 80;
      }
      // (not into a street a retractable bollard closes: systems/bollards.js)
      if (gates && !v.siren && !cyc && !gates.gateOk(v.x + dx * clamp(d, 4, 12), v.z + dz * clamp(d, 4, 12), dx, dz)) score -= 80;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    const lane = lanes ? laneFor(lanes, v.x, v.z, Math.sin(v.heading), Math.cos(v.heading), bus, this.lanePick) : null;
    if (lane) {
      // Towards the middle of the lane (e is how far it lies to the right).
      // (a cyclist keeps to the right of it)
      const e = (lane.c - lane.cur) * lane.right + (v.def.cycle ? 1.1 : 0);
      best -= clamp(e * 0.08, -0.22, 0.22);
    } else if (right) {
      // Keep about 2.4 m from the right edge (a cyclist 1 m), the parked
      // cars' lane being the edge (systems/parkedCars.js); between two rows
      // of them too close for that, in the middle.
      const rx = -Math.cos(v.heading), rz = Math.sin(v.heading);
      const pk = roadOnly && grid.parkLane;
      const rd = pk ? laneEdge(grid, v.x, v.z, rx, rz, 10) : grid.rayDistance(v.x, v.z, rx, rz, 10, 0.5, onRoad);
      const ld = pk ? laneEdge(grid, v.x, v.z, -rx, -rz, 10) : grid.rayDistance(v.x, v.z, -rx, -rz, 10, 0.5, onRoad);
      if (rd + ld > 5) best -= clamp((rd - (v.def.cycle ? 1 : 2.4)) * 0.07, -0.2, 0.2);
      else if (pk && rd + ld > 1.5) best -= clamp((rd - ld) * 0.035, -0.2, 0.2);
    }
    return best;
  }

  // Follow a path of waypoints (police pursuit, missions).
  pathHeading() {
    const v = this.v;
    if (!this.path || this.path.length === 0) return null;
    while (this.path.length > 1 && dist(v.x, v.z, this.path[0].x, this.path[0].z) < 6) this.path.shift();
    const p = this.path[0];
    return Math.atan2(p.x - v.x, p.z - v.z);
  }

  drive(dt, game) {
    const v = this.v, grid = game.grid;
    if (v.dead) { v.physics(dt, { throttle: 0, steer: 0, handbrake: true }, grid); return; }
    this.biasT -= dt;
    if (this.biasT <= 0) { this.biasT = rand.range(2, 6); this.turnBias = rand.pick([-1, 0, 0, 1]); }
    this.hornCd -= dt;
    // A wheelie off the lights: the front springs up, holds, and comes down.
    if (this.wheelieT > 0 || v.wA > 0) {
      if ((this.wheelieT -= dt) > 0 && v.speed > 0.8) v.wA = (v.wA || 0) + (0.38 + 0.05 * Math.sin(this.wheelieT * 5) - (v.wA || 0)) * Math.min(1, dt * 5);
      else {
        this.wheelieT = 0;
        v.wA = Math.max(0, (v.wA || 0) - dt * 1.4);
        if (v.wA === 0) { v.bump = 0.6; const dp = dist(v.x, v.z, game.player.x, game.player.z); if (dp < 40) game.audio.noiseBurst(0.12, 160, 0.25 * (1 - dp / 40)); }
      }
      v.aiWheelie = v.wA > 0;
    }
    let desired;
    // (in the fog they drive slower, on an icy road too: frost.js)
    const icy = game.frost ? game.frost.icy : 0;
    let target = this.cruise * (this.mode === 'cruise' ? (1 - 0.3 * WEATHER.fog) * (1 - 0.4 * icy) : 1), walled = false;
    // Hooted at from behind: a little quicker for a while, and maybe a
    // hoot back with a hand out of the window.
    if (this.hurryT > 0) { this.hurryT -= dt; target = this.cruise * 1.3; }
    if (this.replyT > 0 && (this.replyT -= dt) <= 0) this.answerHoot(game);
    // On its roof or on fire: the driver climbs out and runs.
    if (!v.mission && !v.police && !v.def.bike && ((v.upY !== undefined && v.upY < 0.4) || v.burnTimer > 0)) {
      this.flipT = (this.flipT || 0) + dt;
      if (this.flipT > (v.burnTimer > 0 ? 0.6 : 1.5)) { if (leaveCar(game, v, 'flee')) return; }
    } else this.flipT = 0;
    // The engine died in a crash (vehicle.js crushEnd): hazards on, a stop,
    // a few goes at the starter, then the driver gets out to look.
    if (v.stalled && this.mode !== 'dead') {
      v.blink = 2;
      v.physics(dt, { throttle: v.forwardSpeed > 0.5 ? -0.8 : 0, steer: 0, handbrake: v.speed < 1 }, grid);
      if (v.speed < 1.2 && v.starter(dt) !== 'caught' && v.crankT > 4 && leaveCar(game, v, 'calm')) v.blink = 2;
      return;
    }
    // A wheel torn off in the crash: hazards on, a stop on the bare disc,
    // and the driver gets out to look at the damage.
    if (v.lostN && !v.mission && !v.police && this.mode !== 'dead') {
      v.blink = 2;
      v.physics(dt, { throttle: v.forwardSpeed > 0.5 ? -0.8 : 0, steer: 0, handbrake: v.speed < 1 }, grid);
      if (v.speed < 1.2 && (this.lostT = (this.lostT || 0) + dt) > 1.5 && leaveCar(game, v, 'calm')) v.blink = 2;
      return;
    }
    if (this.mode === 'dead') {
      // The driver slumped at the wheel: the car rolls on, drifting, the
      // horn going under his weight.
      this.deadT += dt;
      if (this.deadSteer === undefined) this.deadSteer = rand.range(-0.3, 0.3);
      v.physics(dt, { throttle: 0, steer: this.deadSteer, handbrake: false }, grid);
      v.brakeLight = 0;
      this.hornCd -= dt;
      if (this.deadT < 10 && this.hornCd <= 0 && dist(v.x, v.z, game.player.x, game.player.z) < 35) { this.hornCd = 0.33; game.audio.tone(330, 0.36, 0.05, 'square'); game.audio.tone(392, 0.36, 0.04, 'square'); }
      return;
    }
    if (this.mode === 'deliver') {
      // Double-parked for a delivery: brake in the lane, hazards on, out.
      this.delivT = (this.delivT || 0) + dt;
      v.physics(dt, { throttle: v.forwardSpeed > 0.5 ? -0.45 : 0, steer: 0, handbrake: v.speed < 1 }, grid);
      v.blink = 2;
      if (v.speed < 0.6 && this.delivT > 1.2) {
        const door = this.door, d = leaveCar(game, v, 'calm');
        if (d) {
          v.blink = 2; v.delivery = d;
          d.brain = courierBrain;
          d.courier = { car: v, door, t: 0, phase: 'back' };
        }
      }
      return;
    }
    if (this.mode === 'bender') {
      // Bumped into another car: stop, hazards on, and get out to see.
      this.benderT += dt;
      v.physics(dt, { throttle: v.forwardSpeed > 0.5 ? -1 : 0, steer: 0, handbrake: v.speed < 1 }, grid);
      v.blink = 2;
      if (this.benderT > this.benderDur && v.speed < 1) {
        const other = this.bender, d = leaveCar(game, v, 'argue');
        if (d) {
          v.exDriver = d;
          const od = other.exDriver && other.exDriver.argue ? other.exDriver : null;
          // Meet half-way between the two driver doors.
          const A = v.doorPoint(1), B = other.doorPoint(1);
          const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, dx = A.x - mx, dz = A.z - mz, l = Math.hypot(dx, dz) || 1;
          let spot = { x: mx + (dx / l) * Math.min(0.85, l), z: mz + (dz / l) * Math.min(0.85, l) };
          if (game.grid.blocked(spot.x, spot.z)) spot = A;
          d.brain = argueBrain; d.state = 'wander';
          d.argue = { car: v, otherCar: other, other: od, spot, t: 0, dur: rand.range(14, 24), sayT: rand.range(0.5, 2), photo: !od && rand() < 0.6 };
          if (od) od.argue.other = d;
        }
      }
      return;
    }
    if (this.mode === 'holdup') {
      // A gun at the window: brake, hands up, get out and leave the car.
      this.holdT += dt;
      v.physics(dt, { throttle: v.forwardSpeed > 0.5 ? -1 : v.forwardSpeed < -0.5 ? 1 : 0, steer: 0, handbrake: v.speed < 1 }, grid);
      v.brakeLight = 1;
      if (this.holdT > this.holdDur && v.speed < 1.2) {
        const pl = game.player, d = leaveCar(game, v, 'flee', { x: pl.x, z: pl.z });
        if (d) {
          d.state = 'hands'; d.timer = rand.range(1.2, 2.2); d.heldT = 0;
          game.speech.say(d, 'carjacked', { force: true, cd: 3 });
        }
      }
      return;
    }
    if (this.mode === 'stop' && this.departT > 0) {
      // Just got in a parked car: a moment, then off.
      this.departT -= dt;
      if (this.departT <= 0) this.mode = 'cruise';
    }
    if (this.mode === 'stop') {
      // Pulling out of a parking space: left indicator; waiting (a taxi
      // for its fare): hazards.
      v.blink = this.departT > 0 ? 1 : 2;
      v.physics(dt, { throttle: 0, steer: 0, handbrake: true }, grid); return;
    }
    // Rammed by the player: stop, then get out to have it out with him.
    if (this.mode === 'rammed') {
      this.rammedT += dt;
      v.physics(dt, { throttle: v.forwardSpeed > 0.5 ? -0.8 : 0, steer: 0, handbrake: v.speed < 1 }, grid);
      v.brakeLight = 1;
      if (v.speed < 1.2 && this.rammedT > 0.9) leaveCar(game, v, 'rage');
      else if (this.rammedT > 5) this.mode = 'panic';
      return;
    }
    if (this.mode === 'follow' && this.target) {
      this.pathT -= dt;
      const tx = this.target.x, tz = this.target.z;
      const dT = dist(v.x, v.z, tx, tz);
      // One search a frame for all of them (a few ms each: police units
      // sent at once all searched in the same frame); the others wait.
      if (this.pathT <= 0 && game.pathAt !== game.time) {
        game.pathAt = game.time;
        this.pathT = dT > 60 ? 1.5 : 0.8;
        this.path = grid.findPath(v.x, v.z, tx, tz, 25000, 1.3);
      }
      if (dT < 30 && grid.clearPath(v.x, v.z, tx, tz, 1.1)) desired = Math.atan2(tx - v.x, tz - v.z);
      else desired = this.pathHeading() ?? this.roadHeading(grid, false);
      target = this.cruise;
      const turn = Math.abs(wrapAngle(desired - v.heading));
      if (turn > 0.8) target = Math.min(target, 9);
    } else {
      desired = this.roadHeading(grid, true, game.world);
      if (this.mode === 'panic' || this.mode === 'flee') target = this.cruise * 1.7;
      // Off the road (pushed onto a sidewalk): head back to the nearest road.
      if (grid.type(v.x, v.z) !== T.ROAD) {
        const r = grid.findNearest(v.x, v.z, (t) => t === T.ROAD, 12);
        if (r) desired = Math.atan2(r.x - v.x, r.z - v.z);
      }
      const turn = Math.abs(wrapAngle(desired - v.heading));
      target *= clamp(1.2 - turn * 1.3, 0.35, 1);
      // Obstacles ahead.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const free = grid.rayDistance(v.x, v.z, fx, fz, 20, 1);
      if (free < 10) target = Math.min(target, free * 0.6);
      if (this.mode !== 'panic' && this.mode !== 'flee') {
        const A = AHEAD;
        A.d = Infinity; A.o = null; A.v = v; A.fx = fx; A.fz = fz; A.skip = this.passing;
        // (a box test first: most of the city's cars and people are far off)
        const x0 = v.x - 30, x1 = v.x + 30, z0 = v.z - 30, z1 = v.z + 30;
        // (a two-wheeler squeezes by closer: what is beside it does not hold it up)
        const narrow = v.def.bike && !v.def.cycle;
        for (const o of game.vehicles) if (o !== v && o.x > x0 && o.x < x1 && o.z > z0 && o.z < z1) aheadCheck(o.x, o.z, narrow ? o.halfW + (this.passFilter ? 0.5 : 0.75) : o.def.bus || v.def.bus ? 2.3 : 1.9, o, o.halfL - 2.3 + v.halfL - 2.3);
        for (const p of game.peds.list) if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1 && !p.dead && !p.inVehicle) aheadCheck(p.x, p.z, 1.4, p, 0);
        if (game.tram && game.tram.mods.length && !game.tram.onRails(v.x, v.z)) for (const m of game.tram.mods) if (m.x > x0 - 10 && m.x < x1 + 10 && m.z > z0 - 10 && m.z < z1 + 10) aheadCheck(m.x, m.z, m.halfW + v.halfW + 0.2, m, m.halfL - 2.3 + v.halfL - 2.3);
        if (!game.player.vehicle && !game.player.sky && game.player.onCar !== v) aheadCheck(game.player.x, game.player.z, 1.4, game.player, 0);
        let blockD = A.d, blocker = A.o;
        A.v = A.o = A.skip = null;
        // Bus stops: pull up at the shelter, doors open a few seconds.
        if (v.def.bus && this.mode === 'cruise') {
          if (this.dwellT > 0) {
            this.dwellT -= dt;
            target = 0;
            if (this.dwellT <= 0) { this.lastStop = this.stopAt; this.stopAt = null; }
          } else {
            const b = this.busStopAhead(game, fx, fz);
            if (b) {
              target = Math.min(target, b.room < 0.4 ? 0 : Math.sqrt(5 * b.room));
              if (b.room < 1 && v.speed < 0.3) { this.stopAt = b.s; this.dwellT = rand.range(7, 11); }
            }
          }
        }
        // A dustcart by the bins its crew is emptying (systems/garbage.js).
        if (this.garbHold) target = 0;
        else if (this.garbAhead != null) target = Math.min(target, this.garbAhead < 0.3 ? 0 : Math.sqrt(3 * this.garbAhead));
        // Traffic lights: stop at the line, before the zebra behind the light.
        const red = this.mode === 'cruise' && !v.mission && !this.rush ? this.redLightAhead(game, fx, fz) : Infinity;
        if (red < Infinity) {
          const room = red - v.halfL - 5;
          target = Math.min(target, room < 0.4 ? 0 : Math.sqrt(7 * room));
          this.redT += dt;
          this.goT = rand.range(0.3, 1.2);
          // A long red: some get their phone out (and miss the green).
          if (this.phoneAt === undefined && this.redT > 2) {
            this.phoneAt = !v.def.bike && !v.def.bus && !v.police && rand() < 0.22;
            const h = this.phoneAt && v.driver && v.driver !== 'player' && v.driver.h;
            if (h) h.drivePhone = rand() < 0.45 ? 'ear' : 'text';
          }
        } else if (this.redT > 0) {
          // Green again: a moment to react, then go (on the phone: late).
          if (this.phoneAt === true) { this.phoneAt = 'late'; this.goT += rand.range(1.5, 4); }
          this.goT -= dt;
          if (this.goT > 0 && v.speed < 1) target = 0;
          else {
            this.redT = 0;
            this.phoneAt = undefined;
            if (v.driver && v.driver.h && v.driver.h.drivePhone) v.driver.h.drivePhone = null; // (put away)
            // (a motorbike off the line with the front up, for the show)
            if (v.def.moto && !v.def.police && !blocker && rand() < 0.35 && dist(v.x, v.z, game.player.x, game.player.z) < 70) this.wheelieT = rand.range(1.3, 2.3);
          }
        }
        // Nose to nose with a car coming the other way (pushed round in a
        // crash, or a one-way street taken wrong): after a while, back off.
        if (blocker && blocker.heading !== undefined && Math.abs(wrapAngle(blocker.heading - v.heading)) > 2.4 && v.speed < 0.5) {
          this.faceT = (this.faceT || 0) + dt;
          if (this.faceT > 3 + (v.id % 3)) { this.faceT = 0; this.reverseT = 1.8; this.turnBias = rand.pick([-1, 1]); }
        } else this.faceT = 0;
        if (blocker) {
          // (Measured to the blocker's end: a bus ahead is 12 m long.)
          const gap = blocker.halfL !== undefined ? blocker.halfL + 1.2 : 3;
          target = Math.min(target, Math.max(0, (blockD - v.halfL - gap) * 0.8));
          // A two-wheeler with something suddenly close: more than a firm
          // stop can take, a fistful of brake (vehicle.js rideBike: leaned
          // over, the front may tuck).
          if (v.def.bike && !v.def.skate) {
            const room = blockD - v.halfL - gap + 1.5, vF0 = v.forwardSpeed;
            if (vF0 > 6 && (vF0 * vF0) / (2 * Math.max(0.3, room)) > 6.5) this.grabT = 0.7;
          }
          if ((blocker === game.player || blocker === game.player.vehicle) && blockD < 8 && this.hornCd <= 0 && v.speed < 1) {
            this.hornCd = rand.range(3, 6);
            if (dist(v.x, v.z, game.player.x, game.player.z) < 30) { game.audio.horn(); game.player.glanceAt(v.x, v.z, 1.4); }
          }
          // Someone crossing where they should not: a blast of the horn, and
          // they hurry (with a word back).
          if (blocker.xing && blocker.xing.jay && blocker.state === 'crossing' && blockD < 16 && this.hornCd <= 0 && !v.def.cycle && v !== game.player.vehicle) {
            this.hornCd = rand.range(4, 8);
            const dp0 = dist(v.x, v.z, game.player.x, game.player.z);
            if (dp0 < 50) {
              const k = 0.1 * (1 - dp0 / 50), f = v.def.van || v.def.bus ? 0.8 : 1;
              game.audio.tone(415 * f, 0.35, k, 'square'); game.audio.tone(349 * f, 0.35, k * 0.75, 'square');
            }
            blocker.hurryT = game.time + 1.4;
            if (game.speech && rand() < 0.6) game.speech.say(blocker, 'honk', { cd: 6 });
          }
          // The light is green and the one in front does not move: a toot.
          // A cyclist rings at someone walking in the road.
          const dp = dist(v.x, v.z, game.player.x, game.player.z);
          if (blocker.ai && red === Infinity && v.speed < 0.5 && blocker.speed < 0.3 && !game.traffic.stuckAhead(blocker) && !(blocker.ai.redT > 0) && !v.def.cycle && !v.def.bus) {
            this.queueT = (this.queueT || 0) + dt;
            if (this.queueT > 3 && this.hornCd <= 0 && dp < 45) {
              this.hornCd = rand.range(5, 9); this.queueT = 0;
              const k = 0.08 * (1 - dp / 45), f = v.def.van ? 0.8 : 1;
              game.audio.tone(392 * f, 0.18, k, 'square'); game.audio.tone(330 * f, 0.18, k * 0.75, 'square');
            }
          } else this.queueT = 0;
          if (v.def.cycle && blocker.halfL === undefined && blocker !== game.player && blockD < 7 && this.hornCd <= 0 && dp < 30) {
            this.hornCd = rand.range(4, 7);
            const k = 0.05 * (1 - dp / 30);
            for (const t of [0, 0.16]) game.audio.tone(2350, 0.4, k, 'sine', t);
          }
        }
        // Something stopped for good ahead (an abandoned or wrecked car, a
        // driver held up, a bus at its stop): after a moment, round it on
        // the left when the lane beside is road and clear.
        // A cyclist ahead, slower than this car: overtake when the other
        // lane is clear, well out to the left.
        // A scooter or motorbike held up behind stopped cars (a queue at the
        // lights, a jam) filters up their left flank to the front, at a
        // little more than walking pace, car after car.
        const twoW = v.def.bike && !v.def.cycle && this.mode === 'cruise' && !v.mission && !v.police;
        if (twoW && blocker && blocker.halfL !== undefined && blocker.def && !blocker.def.bike && !this.passing && blocker.speed < 1.5 && blockD < 12) {
          this.filterWait = (this.filterWait || 0) + dt;
          // (already filtering down the queue: straight on to the next car)
          const wait = this.filterEnd > game.time - 1.5 ? 0 : 0.5 + (v.id % 3) * 0.3;
          if (this.filterWait >= wait && game.traffic.roomToFilter(v, blocker, fx, fz)) { this.passing = blocker; this.passT = 0; this.passFilter = true; this.filterWait = 0; }
        } else if (!this.passing) this.filterWait = 0;
        const slowBike = blocker && blocker.def && blocker.def.cycle && !v.def.cycle && !blocker.dead && blocker.speed < this.cruise - 2 && blockD < 13;
        if (blocker && blocker.halfL !== undefined && !this.passing && this.mode === 'cruise' && !v.def.bus && red === Infinity && (slowBike || (v.speed < 1.5 && blockD < 14 && game.traffic.stuckAhead(blocker)))) {
          this.waitT = (this.waitT || 0) + dt;
          if (this.waitT > (slowBike ? 1 + (v.id % 3) * 0.5 : 2.5 + (v.id % 4) * 0.6) && game.traffic.roomToPass(v, blocker, fx, fz, slowBike ? blocker.speed * 4 : 0)) {
            this.passing = blocker; this.passT = 0; this.waitT = 0;
            // (too close to swing out: back up a little first)
            this.passBack = !slowBike && blockD - v.halfL - blocker.halfL < 4.5;
          }
        } else if (!this.passing) this.waitT = 0;
        if (this.passing) {
          const b = this.passing, bf = Math.sin(b.heading), bz = Math.cos(b.heading);
          const dirOk = Math.abs(wrapAngle(b.heading - v.heading)) < 1.2;
          const ax = dirOk ? bf : fx, az = dirOk ? bz : fz;
          const along = (v.x - b.x) * ax + (v.z - b.z) * az;
          this.passT += dt;
          const bike = !!b.def.cycle, filt = !!this.passFilter;
          if (along > b.halfL + v.halfL + (filt ? 0.6 : bike ? 4 : 2.5) || this.passT > (filt ? 8 : 14) || b.removed || (filt && b.speed > 3)) { if (filt) this.filterEnd = game.time; this.passing = null; this.passFilter = false; }
          else if (filt) {
            // (filtering: close along the car's flank, then back in ahead of it)
            const side = b.halfW + 0.72, lat = (v.x - b.x) * az - (v.z - b.z) * ax;
            const ahead = along + 3;
            const tx = b.x + ax * ahead + az * side, tz = b.z + az * ahead - ax * side;
            desired = Math.atan2(tx - v.x, tz - v.z);
            target = Math.min(target, lat < side - 0.35 ? 2.2 : 4.2);
            blocker = null;
          } else {
            // Aim a little ahead along the stopped car's flank, 3 m to its
            // left (a moving cyclist: 2.6 m, a little faster than him).
            const lat = (v.x - b.x) * az - (v.z - b.z) * ax, side = bike ? 2.6 : 3;
            const ahead = along + (lat < side - 0.6 ? 4 : 7);
            const tx = b.x + ax * ahead + az * side, tz = b.z + az * ahead - ax * side;
            desired = Math.atan2(tx - v.x, tz - v.z);
            target = bike ? Math.min(this.cruise, b.speed + (lat < side - 0.6 ? 1.5 : 5)) : Math.min(this.cruise, lat < 2.4 ? 3 : 6);
            // (backing up straight first, angling out, until there is room)
            if (this.passBack) {
              if (-along - b.halfL - v.halfL > 4.2 || this.passT > 3) this.passBack = false;
              else this.reverseT = Math.max(this.reverseT, 0.05);
            }
            blocker = null;
          }
        }
        // Nose against a kerb or a wall with nothing else holding it (a
        // turn missed into a one-way street's mouth): see below.
        walled = free < 4 && red === Infinity && !blocker && !(this.dwellT > 0);
      }
    }
    // A siren coming up behind: ease off and pull over to the right.
    const SR = game.traffic.sirens;
    if (!v.police && !v.rescue && this.mode === 'cruise' && !this.rush && SR && SR.length) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      for (let si = 0; si < SR.length; si++) {
        const u = SR[si];
        if (u === v || u.speed < 4) continue;
        const dx = u.x - v.x, dz = u.z - v.z, along = dx * fx + dz * fz;
        if (along > -3 || along < -40 || Math.abs(dx * fz - dz * fx) > 5) continue;
        target = Math.min(target, 2.5);
        if (grid.rayDistance(v.x, v.z, -fz, fx, 4, 0.5) > 2.2) desired -= 0.35;
        break;
      }
    }
    // Pulled over by a police car behind (a roadside check): right
    // indicator, easing off towards the kerb, then stopped, hazards on.
    if (this.pullOver && this.mode === 'cruise') {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      target = Math.min(target, this.pullOver.v);
      this.pullOver.v = Math.max(0, this.pullOver.v - dt * 2.2);
      if (v.speed > 2.5 && grid.rayDistance(v.x, v.z, -fz, fx, 4, 0.5) > 1.9) desired -= 0.3;
      v.blink = -1;
      if (v.speed < 0.4 && this.pullOver.v < 0.5) { this.mode = 'stop'; this.departT = 0; this.pulled = true; }
    }
    // The player's car coming straight at us (the wrong way down the lane,
    // or cutting across): swerve away if there is room, stand on the brake,
    // lean on the horn and flash the headlights.
    const pv = game.player.vehicle;
    if (pv && pv !== v && this.mode === 'cruise' && !v.police && !v.def.cycle && !pv.isBoat && pv.speed > 6 && !(this.evadeT > 0)) {
      const rx = pv.x - v.x, rz = pv.z - v.z;
      if (rx * rx + rz * rz < 3600) {
        const wx = pv.vx - v.vx, wz = pv.vz - v.vz, w2 = wx * wx + wz * wz;
        const t = w2 > 4 ? -(rx * wx + rz * wz) / w2 : -1;
        if (t > 0 && t < 2.2) {
          const cx = rx + wx * t, cz = rz + wz * t; // where it will be, from us
          if (Math.hypot(cx, cz) < v.halfW + pv.halfW + 0.5) {
            const lat = cx * Math.cos(v.heading) - cz * Math.sin(v.heading); // > 0: on our left
            this.evadeT = 1.1; this.evadeSide = lat > -0.4 ? -1 : 1; // (head on: to the right) this.evaded = pv;
            v.flashT = 0.9;
            const dp = Math.hypot(rx, rz);
            if (this.hornCd <= 0) {
              this.hornCd = 2;
              const k = clamp(1.3 - dp / 45, 0.2, 1);
              game.audio.tone(392, 0.95, 0.08 * k, 'square'); game.audio.tone(330, 0.95, 0.06 * k, 'square');
            }
            if (game.speech && v.driver && v.driver !== 'player' && rand() < 0.7) game.speech.say(v.driver, 'nearMiss', { cd: 5 });
          }
        }
      }
    }
    if (this.evadeT > 0) {
      this.evadeT -= dt;
      const sd = this.evadeSide, c = Math.cos(v.heading), sn = Math.sin(v.heading);
      // (towards the kerb on our right, or the other way if it comes from there)
      if (grid.rayDistance(v.x, v.z, sd * c, -sd * sn, 3.5, 0.5) > 1.8) desired = v.heading + sd * 0.7;
      target = Math.min(target, Math.max(0, v.speed - 6));
    }
    let steer = clamp(wrapAngle(desired - v.heading) * 2.2, -1, 1);
    let throttle;
    const vF = v.forwardSpeed;
    // Held still (light, queue): foot on the brake, no creeping.
    const hold = target < 0.3 && vF < 2;
    if (hold) throttle = vF > 0.6 ? -0.6 : 0;
    else if (vF < target - 0.5) throttle = 1;
    else if (vF > target + 1.5) throttle = -0.7;
    else throttle = 0.15;
    // Stuck: reverse a moment.
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      throttle = this.passBack ? (vF < -2 ? 0.2 : -0.6) : -1; steer = -steer;
    } else if (target > 2) {
      // No progress for a while (wall, tree, parked car): back up.
      this.stuckT += dt;
      if (!this.anchor) this.anchor = { x: v.x, z: v.z };
      if (this.stuckT > 1.8) {
        const moved = dist(v.x, v.z, this.anchor.x, this.anchor.z);
        this.anchor = { x: v.x, z: v.z };
        this.stuckT = 0;
        if (moved < 2) { this.reverseT = 1.3; this.turnBias = rand.pick([-1, 1]); this.stuckCount = (this.stuckCount || 0) + 1; }
        else this.stuckCount = 0;
      }
    } else { this.stuckT = 0; this.anchor = null; }
    // Walled in for 2.5 s: back up and try the other way.
    this.wallT = walled && vF < 0.5 && this.reverseT <= 0 ? (this.wallT || 0) + dt : 0;
    if (this.wallT > 2.5) { this.wallT = 0; this.reverseT = 1.6; this.turnBias = rand.pick([-1, 1]); }
    // Indicators: through a turn and a moment after; left to pull out round
    // a stopped car, right to pull back in. None in a panic.
    let sig = 0;
    if (this.passing) {
      const b = this.passing, al = (v.x - b.x) * Math.sin(b.heading) + (v.z - b.z) * Math.cos(b.heading);
      sig = al < 0 ? 1 : -1;
    } else if (this.mode !== 'panic' && this.mode !== 'flee' && v.speed > 0.8 && !(this.reverseT > 0)) {
      const td = wrapAngle(desired - v.heading);
      if (Math.abs(td) > 0.45) sig = td > 0 ? 1 : -1;
    }
    if (sig) { v.blink = sig; this.blinkT = 1.2; }
    else if ((this.blinkT = (this.blinkT || 0) - dt) <= 0) v.blink = 0;
    let grab = false;
    if (this.grabT > 0) { this.grabT -= dt; if (!(this.reverseT > 0) && vF > 0.5) { throttle = -1; grab = true; } }
    v.physics(dt, { throttle, steer: hold ? steer * 0.3 : steer, handbrake: hold && vF <= 0.6 && !(this.reverseT > 0), grab, hurry: this.mode === 'panic' || this.mode === 'flee' || this.mode === 'follow' }, grid);
    if (hold) v.brakeLight = 1;
  }
}

export class TrafficSystem {
  constructor(game) {
    this.game = game;
    this.target = 22;
    this.spawnCd = 0;
    this.parkedDone = false;
  }

  // Heading along the road at a point: the direction with the longest run.
  roadDir(x, z) {
    const g = this.game.grid;
    let best = 0, bd = -1;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const d = g.rayDistance(x, z, Math.sin(a), Math.cos(a), 40, 1, (t) => t !== T.ROAD);
      if (d > bd) { bd = d; best = a; }
    }
    return best;
  }

  spawnTraffic(x, z, type = null) {
    const g = this.game;
    let h = this.roadDir(x, z);
    const kind = type || rand.pick(TRAFFIC_TYPES);
    // Round Bellecour: the way the street is driven, in a lane.
    const bus = kind === 'bus', pick = rand();
    // (and the way of a one-way street)
    const ow = oneWayOf(g.grid), cyc = !!VEHICLE_TYPES[kind].cycle;
    const ok = (a) => wayAllowed(g.world, x, z, Math.sin(a), Math.cos(a), bus) && wayOk(ow, x, z, Math.sin(a), Math.cos(a), bus, cyc);
    if (!ok(h)) {
      h += Math.PI;
      if (!ok(h)) return null;
    }
    const lane = laneFor(g.world, x, z, Math.sin(h), Math.cos(h), bus, pick);
    if (lane) {
      h = lane.S.axis === 'x' ? (lane.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (lane.dir > 0 ? 0 : Math.PI);
      if (lane.S.axis === 'x') z = lane.c; else x = lane.c;
    } else {
      // Shift onto the right half of the road (of what the parked cars
      // leave of it).
      const rx = -Math.cos(h), rz = Math.sin(h);
      const rd = laneEdge(g.grid, x, z, rx, rz, 8);
      if (rd > 2.5) { x += rx * (rd - 2.2); z += rz * (rd - 2.2); }
    }
    // (the spot checked before the car is built: a build is a few ms)
    if (!fitsAt(kind, x, z, h, g.grid)) return null;
    const gap = VEHICLE_TYPES[kind].bus ? 13 : 7;
    for (const o of g.vehicles) if (Math.abs(o.x - x) < 13 && Math.abs(o.z - z) < 13 && dist(o.x, o.z, x, z) < (o.def.bus ? 13 : gap)) return null;
    const v = new Vehicle(kind, x, z, h);
    v.ai = new Driver(v, v.def.bus ? { cruise: rand.range(8, 10) } : v.def.cycle ? { cruise: rand.range(4.2, 5.8) } : {});
    v.ai.lanePick = pick;
    const driver = new Ped(g, v.x, v.z);
    driver.inVehicle = v;
    v.driver = driver;
    // A third of the town bikes are food deliveries, in a hurry.
    if (kind === 'velo' && rand() < 0.35) { driver.h.setDeliveryBag(rand.pick([0x1f2326, 0x2f6b3a, 0xd9661f, 0x3a3f8f, 0x8a1c1c])); v.ai.cruise = rand.range(5.6, 7); }
    driver.sync();
    g.peds.list.push(driver);
    g.addVehicle(v);
    const sp = v.def.maxSpeed > 0 ? v.ai.cruise * 0.8 : 0;
    v.vx = Math.sin(h) * sp; v.vz = Math.cos(h) * sp;
    v.sync();
    return v;
  }

  // The scooters of the motorbike bays and the vans of the delivery bays
  // round place Bellecour (once). One at a time (a generator): update()
  // places a few milliseconds' worth a frame.
  *placeParked() {
    const g = this.game, grid = g.grid;
    // The real motorbike bays (round place Bellecour): a row of scooters
    // backed up to the kerb in the parking lane, a gap or two.
    for (const b of g.world.motoBays || []) {
      let best = null;
      for (let dz = -6; dz <= 6; dz += 0.5) {
        for (let dx = -6; dx <= 6; dx += 0.5) {
          const x = b.x + dx, z = b.z + dz;
          if (grid.type(x, z) !== T.ROAD) continue;
          const de = grid.distE(x, z);
          if (de < 1.6 || de > 2.0) continue;
          const d = dx * dx + dz * dz;
          if (!best || d < best.d) best = { x, z, d };
        }
      }
      if (!best) continue;
      const gx = grid.distE(best.x + 1, best.z) - grid.distE(best.x - 1, best.z);
      const gz = grid.distE(best.x, best.z + 1) - grid.distE(best.x, best.z - 1);
      const l = Math.hypot(gx, gz) || 1, nx = gx / l, nz = gz / l; // away from the kerb
      // Backed up to the kerb: the grid's road edge found to 10 cm (the
      // kerb itself stands up to half a cell inside it), the row's middle
      // 1.45 m out, clear of the bus lane beside the bay.
      let kb = 0;
      while (kb < 3 && grid.type(best.x - nx * (kb + 0.1), best.z - nz * (kb + 0.1)) === T.ROAD) kb += 0.1;
      best.x += nx * (1.45 - kb); best.z += nz * (1.45 - kb);
      for (let k = -3; k <= 3; k++) {
        if (rand() < 0.3) continue;
        const x = best.x - nz * k * 0.95, z = best.z + nx * k * 0.95;
        // (The colours of the scooters parked in Lyon: mostly black, white
        // and greys.)
        const kind = rand() < 0.25 ? 'moto' : 'scooter', hh = Math.atan2(nx, nz) + rand.range(-0.1, 0.1);
        if (!fitsAt(kind, x, z, hh, grid)) continue;
        const v = new Vehicle(kind, x, z, hh, rand.pick([0x161618, 0x161618, 0xe9e9e6, 0xe9e9e6, 0x8c9196, 0x3a3f45, 0x22314d, 0x7d1c1c]));
        v.parked = true;
        g.addVehicle(v);
        yield;
      }
    }
    // The real delivery bays (round place Bellecour, world/publicKit.js):
    // a van unloading in most of them in their hours; out of them, now and
    // then a car parked there all the same.
    const hour = g.sky ? g.sky.time : 12;
    for (const b of g.world.deliveryBays || []) {
      const open = !b.h || (hour >= b.h[0] && hour < b.h[1]);
      if (rand() < (open ? 0.3 : 0.75)) continue;
      const tx = -Math.cos(b.ry), tz = Math.sin(b.ry); // along the bay, the way the cars drive
      const o = rand.range(-(b.l / 2 - 3), b.l / 2 - 3);
      const kind = open ? 'utilitaire' : 'citadine';
      if (!fitsAt(kind, b.x + tx * o, b.z + tz * o, Math.atan2(tx, tz), grid)) continue;
      // (a car the photographs show parked there already)
      if (g.parkedCars && g.parkedCars.occupied(b.x + tx * o, b.z + tz * o, 1.5)) continue;
      const v = new Vehicle(kind, b.x + tx * o, b.z + tz * o, Math.atan2(tx, tz));
      v.parked = true;
      g.addVehicle(v);
      yield;
    }
    // (the cars parked along the kerbs: systems/parkedCars.js, where the
    // aerial photographs show them)
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (!this.parkedDone) {
      const t0 = performance.now();
      if (!this.parking) this.parking = this.placeParked();
      while (performance.now() - t0 < 4) if (this.parking.next().done) { this.parkedDone = true; this.parking = null; break; }
    }
    const px = pl.x, pz = pl.z;
    const night = g.sky.night;
    const target = Math.round(this.target * (1 - night * 0.4));
    // The evenings of the Fête des Lumières: no car or bus inside the
    // Presqu'île's security perimeter (world/fetePerimeter.js).
    const per = g.world.bellecour && g.world.bellecour.perimeter;
    const closed = per && per.active ? per : null;
    let count = 0;
    // (a car with a driver never sleeps: the awake ones are enough)
    const awake = g.awake || g.vehicles;
    for (const v of awake) if (v.ai && !v.removed && !v.police && !v.mission && v.ai.mode !== 'stop') count++;
    this.spawnCd -= dt;
    if (count < target && this.spawnCd <= 0) {
      this.spawnCd = 0.25;
      // A few TCL buses on the wide streets.
      const buses = g.vehicles.reduce((n, v) => n + (v.def.bus && v.ai ? 1 : 0), 0);
      const wantBus = buses < 3 && rand() < 0.3;
      for (let tries = 0; tries < 10; tries++) {
        const a = rand() * Math.PI * 2, r = rand.range(60, 150);
        const x = px + Math.sin(a) * r, z = pz + Math.cos(a) * r;
        if (g.grid.type(x, z) !== T.ROAD || g.grid.distE(x, z) < (wantBus ? 4.5 : 2)) continue;
        if (closed && (closed.inside(x, z) || closed.near(x, z, 30))) continue;
        const cam = g.camera.position;
        if (r < 100 && g.grid.lineOfSight(cam.x, cam.z, x, z)) continue;
        if (this.spawnTraffic(x, z, wantBus ? 'bus' : null)) break;
      }
    }
    // Sirens on the road this frame (police units, ambulance, fire engine,
    // a stolen police car or ambulance the player drives), for the yield.
    const S = this.sirens || (this.sirens = []);
    S.length = 0;
    for (const u of g.police.units) if (u.siren && !u.dead && u.driver) S.push(u);
    for (const e of [g.rescue && g.rescue.unit && g.rescue.unit.v, g.fireBrigade && g.fireBrigade.unit && g.fireBrigade.unit.v, pl.vehicle]) if (e && e.siren && !e.dead && e.driver) S.push(e);
    const ts = g.trafficStop && g.trafficStop.s;
    if (ts && ts.chase && ts.v.siren && !ts.v.dead && ts.v.driver) S.push(ts.v);
    for (const v of awake) {
      if (!v.ai || v.removed || v.police || v.isPolice || v.towMove || v.parkMove) continue;
      if (v.driver && v.driver.dead && v.ai.mode !== 'dead') { v.ai.mode = 'dead'; v.ai.deadT = 0; }
      if (!v.driver) continue;
      const d = dist(v.x, v.z, px, pz);
      if (d > 170 && !v.mission && !v.rescue) { g.removeVehicle(v); continue; }
      // Inside the perimeter, or held up at a checkpoint: gone as soon as
      // nobody sees it.
      if (closed && !v.mission && v !== pl.vehicle && (closed.inside(v.x, v.z) || closed.near(v.x, v.z, 25)) && !this.inView(v, d)) { g.removeVehicle(v); continue; }
      if (d > 130 && !v.mission) continue;
      // Hopelessly stuck (backed up three times without getting free):
      // gone as soon as nobody sees it, the way traffic thins out anyway.
      if (!v.mission && !v.rescue && v !== pl.vehicle && v.ai.stuckCount >= 3 && !this.inView(v, d)) { g.removeVehicle(v); continue; }
      v.ai.drive(dt, g);
    }
    this.unparkTick(dt);
    this.deliveryTick(dt);
    // Parked and abandoned cars far away disappear (not the player's last car).
    // (four times a second is soon enough)
    if ((this.sweepT = (this.sweepT || 0) - dt) > 0) return;
    this.sweepT = 0.25;
    for (let i = g.vehicles.length - 1; i >= 0; i--) {
      const v = g.vehicles[i];
      if (v.driver || v.mission || v === g.player.lastVehicle || v.police || v.personal) continue;
      const d = dist(v.x, v.z, px, pz);
      if (!v.parked && d > 200) g.removeVehicle(v);
      // Wrecks left on their roof: cleared once out of sight.
      else if (!v.parked && (v.upY < 0.4 || v.lostN) && d > 50 && !this.inView(v, d)) g.removeVehicle(v);
    }
  }

  // Now and then a passer-by walks to a parked car near the player, gets in
  // and drives off.
  // Now and then a van stops in its lane to drop a parcel at a door on
  // the right-hand pavement (double-parked, hazards on); traffic behind
  // waits or goes round it.
  deliveryTick(dt) {
    const g = this.game, pl = g.player;
    this.delivCd = (this.delivCd ?? rand.range(10, 20)) - dt;
    if (this.delivCd > 0) return;
    this.delivCd = rand.range(25, 50);
    if (g.interior || g.police.wanted > 0 || this.vehicles?.length === 0) return;
    const doors = g.world.streetDoors;
    if (!doors || !doors.length) return;
    let busy = 0;
    for (const v of g.vehicles) if (v.delivery || (v.ai && v.ai.mode === 'deliver')) busy++;
    if (busy >= 2) return;
    const vans = g.vehicles.filter((v) => v.ai && v.ai.mode === 'cruise' && v.type === 'utilitaire' && v.driver && v.driver !== 'player' && !v.driver.dead &&
      !v.police && !v.mission && !v.rescue && !v.hailed && !v.ai.passing && v.speed > 2);
    for (const v of vans) {
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (d < 30 || d > 120) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
      // A door ahead on the right, within a few metres of the kerb.
      let best = null, bs = 1e9;
      for (const dr of doors) {
        const dx = dr.x - v.x, dz = dr.z - v.z;
        if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
        const ahead = dx * fx + dz * fz, side = dx * rx + dz * rz;
        if (ahead < 4 || ahead > 14 || side < 1.5 || side > 9) continue;
        if (!g.grid.lineOfSight(v.x + rx * 1.4, v.z + rz * 1.4, dr.x + dr.nx * 0.7, dr.z + dr.nz * 0.7)) continue;
        if (ahead < bs) { bs = ahead; best = dr; }
      }
      if (!best) continue;
      v.ai.mode = 'deliver'; v.ai.door = best; v.ai.delivT = 0;
      return v;
    }
    return null;
  }

  unparkTick(dt) {
    const g = this.game, pl = g.player;
    this.unparkCd = (this.unparkCd ?? rand.range(8, 15)) - dt;
    if (this.unparkCd > 0) return;
    this.unparkCd = rand.range(12, 30);
    if (g.interior || g.police.wanted >= 3) return;
    const per = g.world.bellecour && g.world.bellecour.perimeter;
    const cars = g.vehicles.filter((v) => v.parked && !v.isBoat && !v.def.bike && !v.def.bus && !v.def.armored && !v.dead && !v.mission && !v.export && !v.playerOwned && !v.glassBroken && !(v.alarmT > 0) &&
      v !== pl.lastVehicle && !(g.time - v.parkedT < 90) && (v.upY === undefined || v.upY > 0.9) && !(per && per.active && per.inside(v.x, v.z)) &&
      dist(v.x, v.z, pl.x, pl.z) > 15 && dist(v.x, v.z, pl.x, pl.z) < 90);
    for (let k = 0; k < 6 && cars.length; k++) {
      const v = cars.splice(Math.floor(rand() * cars.length), 1)[0];
      const door = v.doorPoint(1);
      if (g.grid.blocked(door.x, door.z)) continue;
      // Room to pull out: road ahead or behind.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      if (g.grid.rayDistance(v.x, v.z, fx, fz, 10, 0.4) < 6) continue;
      // (and no other car right in front of it)
      if (g.vehicles.some((o) => { if (o === v) return false; const dx = o.x - v.x, dz = o.z - v.z, al = dx * fx + dz * fz; return al > 0 && al < 9 && Math.abs(dx * fz - dz * fx) < 2.2; })) continue;
      let best = null, bd = 35;
      for (const p of g.peds.list) {
        if (p.state !== 'wander' || p.brain || p.inVehicle || p.cop || p.persistent || p.dead || p.rag || p.bench || p.partner) continue;
        const d = dist(p.x, p.z, door.x, door.z);
        if (d < bd && d > 3) { bd = d; best = p; }
      }
      if (!best) continue;
      best.brain = ownerBrain; best.ownCar = v; best.ownT = 0;
      return;
    }
  }

  // In plain sight of the camera (ahead of it and not behind a building).
  inView(v, d) {
    const g = this.game, cam = g.camera.position;
    if (d > 110) return false;
    const dx = v.x - cam.x, dz = v.z - cam.z;
    if (-Math.sin(g.cam.yaw) * dx - Math.cos(g.cam.yaw) * dz < 0.35 * Math.hypot(dx, dz)) return false;
    return g.grid.lineOfSight(cam.x, cam.z, v.x, v.z);
  }

  // Is the car ahead stopped for good (not just queueing in traffic)?
  stuckAhead(b) {
    if (b.dead || !b.driver) return true;
    const ai = b.ai;
    if (!ai) return b.driver !== 'player';
    if (ai.mode === 'holdup' || ai.mode === 'dead' || ai.mode === 'rammed' || ai.mode === 'deliver' || ai.mode === 'park') return true;
    if (ai.mode === 'stop' && !(ai.departT > 0)) return true;
    return ai.dwellT > 0 || !!ai.garbHold;
  }

  // A two-wheeler's way up the left flank of a stopped car: road under
  // it, and nobody in that narrow corridor (nor coming the other way).
  roomToFilter(v, b, fx, fz) {
    const game = this.game, grid = game.grid;
    const lx = fz, lz = -fx;
    const side = b.halfW + 0.72;
    const a0 = (b.x - v.x) * fx + (b.z - v.z) * fz, span = a0 + b.halfL + v.halfL + 2;
    // (the corridor's line, from the bike's own lateral place)
    const l0 = (b.x - v.x) * lx + (b.z - v.z) * lz + side;
    for (let a = 1; a <= span; a += 1.5) {
      const x = v.x + fx * a + lx * l0, z = v.z + fz * a + lz * l0;
      if (grid.type(x, z) !== T.ROAD) return false;
    }
    for (const o of game.vehicles) {
      if (o === v || o === b || o.isBoat) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (Math.abs(dx) > 40 || Math.abs(dz) > 40) continue;
      const al = dx * fx + dz * fz, lat = dx * lx + dz * lz;
      if (Math.abs(lat - l0) > o.halfW + 0.55) continue;
      const oncoming = Math.sin(o.heading) * fx + Math.cos(o.heading) * fz < -0.5;
      if (al > -1 && al < span + (oncoming ? 18 + o.speed * 2 : 2)) return false;
    }
    for (const p of game.peds.list) {
      if (p.dead || p.inVehicle) continue;
      const dx = p.x - v.x, dz = p.z - v.z, al = dx * fx + dz * fz;
      if (al > 0 && al < span && Math.abs(dx * lx + dz * lz - l0) < 0.9) return false;
    }
    return true;
  }

  // A clear road lane on the left of the stopped car, from here to past it.
  roomToPass(v, b, fx, fz, extra = 0) {
    const game = this.game, grid = game.grid;
    const lx = fz, lz = -fx;
    const span = (b.x - v.x) * fx + (b.z - v.z) * fz + b.halfL + v.halfL + 4 + extra;
    for (let a = 0; a <= span; a += 2) {
      for (const off of [2.2, 3.4]) {
        const x = v.x + fx * a + lx * off, z = v.z + fz * a + lz * off;
        if (grid.type(x, z) !== T.ROAD) return false;
      }
    }
    for (const o of game.vehicles) {
      if (o === v || o === b || o.isBoat) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (Math.abs(dx) > 50 || Math.abs(dz) > 50) continue;
      const al = dx * fx + dz * fz, lat = dx * lx + dz * lz;
      if (lat < 0.8 || lat > 4.8) continue;
      // (oncoming traffic further off counts too)
      const oncoming = Math.sin(o.heading) * fx + Math.cos(o.heading) * fz < -0.5;
      if (al > -6 && al < span + (oncoming ? 25 + o.speed * 2 : 4)) return false;
    }
    if (!game.player.vehicle) {
      const dx = game.player.x - v.x, dz = game.player.z - v.z, al = dx * fx + dz * fz, lat = dx * lx + dz * lz;
      if (lat > 0.5 && lat < 4.8 && al > -2 && al < span) return false;
    }
    return true;
  }

  // The player points a gun at a driver: a slow car stops and its driver
  // gets out with his hands up; one at speed (or a bold one) floors it.
  holdUp(v, d) {
    const g = this.game, ai = v.ai, dr = v.driver;
    if (!ai || ai.held || !dr || dr === 'player' || dr.dead || dr.inVehicle !== v) return false;
    if (v.police || v.mission || v.rescue || v.isBoat || v.def.bus || ai.mode === 'dead') return false;
    ai.held = true;
    const bold = v.speed > 4 ? 0.7 : d < 5 ? 0.08 : 0.25;
    if (rand() < bold) {
      ai.mode = 'panic'; ai.cruise = Math.max(ai.cruise, 15);
      if (g.speech) g.speech.say(dr, 'panic', { cd: 3 });
      return false;
    }
    ai.mode = 'holdup'; ai.holdT = 0; ai.holdDur = rand.range(0.7, 1.4);
    if (g.speech) g.speech.say(dr, 'aimed', { cd: 3, force: true });
    g.events.emit('holdUp', v);
    g.police.crime(1, v.x, v.z, 'carjack');
    return true;
  }

  // The player sounds the horn: the car right ahead of him in his lane
  // reacts (hoots of the last 10 s count up).
  honked(pv) {
    const ch = Math.sin(pv.heading), cz = Math.cos(pv.heading);
    let best = null, bd = 24;
    for (const v of this.game.vehicles) {
      const ai = v.ai;
      if (v === pv || !ai || !ai.hooted || v.police || v.mission || v.rescue || v.dead || v.isBoat) continue;
      const dx = v.x - pv.x, dz = v.z - pv.z;
      if (Math.abs(dx) > bd || Math.abs(dz) > bd) continue;
      const along = dx * ch + dz * cz, side = dx * cz - dz * ch;
      if (along < pv.halfL || along - v.halfL - pv.halfL > bd || Math.abs(side) > 2.2) continue;
      if (Math.cos(v.heading - pv.heading) < 0.75) continue;
      bd = along - v.halfL - pv.halfL; best = v;
    }
    if (!best) return null;
    const ai = best.ai, now = this.game.time;
    ai.hoots = now - (ai.hootAt || -99) < 10 ? (ai.hoots || 0) + 1 : 1;
    ai.hootAt = now;
    ai.hooted(this.game, ai.hoots);
    return best;
  }

  // Two cars of the traffic bump into each other, gently: both stop, and
  // the drivers get out to argue it over.
  fenderBender(a, b) {
    const pl = this.game.player;
    for (const v of [a, b]) {
      const ai = v.ai, d = v.driver;
      if (!ai || ai.reacted || !d || d === 'player' || d.dead || d.inVehicle !== v) return false;
      if (v.police || v.mission || v.rescue || v.isBoat || v.def.bus || v.def.bike || v.hailed || v.crew?.length) return false;
      if (ai.mode !== 'cruise' && ai.mode !== 'stop') return false;
    }
    if (dist(a.x, a.z, pl.x, pl.z) > 100 || rand() > 0.7) return false;
    for (const [v, o] of [[a, b], [b, a]]) {
      v.ai.reacted = true; v.ai.mode = 'bender'; v.ai.bender = o;
      v.ai.benderT = 0; v.ai.benderDur = rand.range(1.2, 2.6);
    }
    return true;
  }

  // Shots fired: nearby drivers floor it.
  panic(x, z, r = 40) {
    for (const v of this.game.vehicles) {
      if (!v.ai || v.police || !v.driver || v.mission || v.ai.mode === 'holdup' || v.ai.mode === 'dead' || v.ai.mode === 'bender') continue;
      if (dist(v.x, v.z, x, z) < r) { v.ai.mode = 'panic'; v.ai.cruise = Math.max(v.ai.cruise, 14); }
    }
  }
}
