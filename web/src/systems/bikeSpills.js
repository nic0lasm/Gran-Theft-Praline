// Riders of the traffic coming off their two-wheelers. A scooter, a
// motorbike or a bicycle of the traffic rides on the same lean dynamics as
// the player's (entities/vehicle.js rideBike), and when it goes down, it
// goes down for real:
//  - struck by a car or striking one (any car, not only the player's), a
//    wall, a post, a pedestrian: the rider is thrown with the speed he had,
//    over the bars when it came from the front;
//  - a fistful of brake in a fright while leaned over (traffic.js grab):
//    the front tucks, the bike lowsides, rider and bike slide down the road
//    side by side;
//  - a car door opened in his path (the player getting out, a driver
//    leaving his car): over the door, which is slammed back or torn off;
//  - the rider shot dead: he slumps off, the bike runs on a few metres and
//    falls.
// The bike lies on its side (a motor one as a loose body in the physics
// engine, carDynamics.js props, grinding sparks while it slides; a bicycle
// laid down), and a rider who is not too badly hurt gets up, walks back,
// lifts it and rides off; hurt by the player, some come at him instead.
import { rand, dist, dampAngle, clamp } from '../util.js';
import { leaveCar, rageBrain } from './roadRage.js';
import { Driver } from './traffic.js';

const PICK_T = 1.3; // lifting the bike back up (s)

export class BikeSpills {
  constructor(game) {
    this.game = game;
    this.down = []; // { v, p, t }: riders down, their bike beside them
    this.n = { crash: 0, low: 0, door: 0, wall: 0, ped: 0, shot: 0, remount: 0 }; // (counts, for the probes)
  }

  // Is this a rider of the traffic on his two-wheeler? (police and mission
  // riders keep to their own systems, unless any: struck by the player)
  static riding(v, any = false) {
    const d = v && v.driver;
    return !!d && d !== 'player' && v.def.bike && !v.def.skate && !v.isBoat && d.inVehicle === v && (any || (!v.police && !v.mission && !v.rescue));
  }

  // Throws the rider of v off. kind: 'crash' | 'wall' | 'ped' | 'low' |
  // 'door' | 'shot'; (vx, vz): the speed he had; k: how hard (m/s);
  // by: 'player' when the player caused it.
  spill(v, kind, vx, vz, k, by = null) {
    const g = this.game, pl = g.player;
    if (!BikeSpills.riding(v, true)) return null;
    const p = v.driver, sp = Math.hypot(vx, vz);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const lean = v.bikeLean || 0;
    let side = kind === 'low' ? (v.lowside || Math.sign(lean) || 1) : Math.abs(lean) > 0.1 ? Math.sign(lean) : rand() < 0.5 ? -1 : 1;
    v.lowside = 0;
    if (p.dead) {
      // (no one gets out: he slumps off the side)
      p.inVehicle = null;
      v.driver = null; v.ai = null; v.blink = 0; v.brakeLight = 0;
    } else if (!leaveCar(g, v, by === 'player' && kind !== 'shot' && rand() < 0.35 ? 'rage' : 'calm')) return null;
    // Where he leaves it: over the bars ahead of it, beside it low down.
    const ahead = kind === 'low' || kind === 'shot' ? 0.1 : 0.55;
    const sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
    let x = v.x + fx * ahead - sx * side * 0.35, z = v.z + fz * ahead - sz * side * 0.35;
    if (g.grid.blocked(x, z)) { x = v.x; z = v.z; }
    p.x = x; p.z = z; p.heading = p.vh = v.heading;
    p.sync();
    let fly;
    if (kind === 'low') {
      // Low and sliding, beside the bike, on the side it went down.
      fly = { vx: vx * 0.92, vz: vz * 0.92, vy: 0.35, spin: (1 + sp * 0.08) * -side };
      v.vx = vx * 0.85; v.vz = vz * 0.85;
    } else if (kind === 'shot') {
      fly = { vx: vx * 0.8 - sx * side * 1.2, vz: vz * 0.8 - sz * side * 1.2, vy: 0.4, spin: 1.2 * -side };
      v.coastT = 1.2; // (the bike runs on a little, then down)
      v.dropT = 0.5 + rand() * 0.6;
    } else if (kind === 'door') {
      // Stopped dead by the door: up and over it.
      fly = { vx: vx * 0.75, vz: vz * 0.75, vy: 1.6 + sp * 0.1, spin: 3 + sp * 0.25 };
      v.vx = vx * 0.08; v.vz = vz * 0.08;
    } else {
      // Over the bars, with the speed the rider still had.
      const up = kind === 'ped' ? 0.9 : 1.2;
      fly = { vx: vx * 0.85, vz: vz * 0.85, vy: up + Math.min(4, sp * 0.13), spin: 2.5 + sp * 0.22 };
      if (kind === 'wall') { v.vx *= 0.3; v.vz *= 0.3; }
    }
    if (!p.dead) {
      p.fly = fly;
      // (a helmet and a jacket on a motorbike; nothing on a bicycle)
      const prot = v.def.cycle ? 1 : 0.7;
      // (people are tough: a fall at 50 km/h hurts, a blow at 60 may kill)
      const dmg = kind === 'low' ? 3 + sp * 0.8 : kind === 'shot' ? 0 : Math.max(4, (k - 3) * 3.6) * prot;
      if (dmg > 0) p.damage(dmg, by, 'runover');
      if (!p.dead && !(p.brain === rageBrain)) {
        p.brain = remountBrain;
        p.remount = { v, t: 0, phase: 'wait', pickT: 0, by };
      }
      if (!p.dead && dist(p.x, p.z, pl.x, pl.z) < 60 && g.speech && rand() < 0.6) g.speech.say(p, 'panic', { cd: 4 });
    } else {
      p.fly = fly;
    }
    // The bike goes down on that side: a loose body in the engine near the
    // player (motor ones; a bicycle too, light), laid down otherwise.
    // (lean > 0 tips the top to the bike's right, as knock > 0 turns the
    // loose body about its length)
    if (kind !== 'shot') { v.knock = -side; v.dumpLean = 1.38 * v.knock; }
    v.spilled = g.time;
    v.bikeLean = 0; v.grabbed = false;
    v.parked = false;
    if (dist(v.x, v.z, pl.x, pl.z) < 90 && kind !== 'shot') g.audio.crash(Math.min(12, 3 + k * 0.6), v.x, v.z);
    this.n[kind] = (this.n[kind] || 0) + 1;
    this.last = { kind, v, p, k: +k.toFixed ? +k.toFixed(1) : k, t: g.time };
    if (!p.dead) this.down.push({ v, p, t: 0 });
    return p;
  }

  update(dt) {
    const g = this.game;
    if (g.interior) return;
    for (const v of g.vehicles) {
      if (!v.def.bike || v.def.skate || v.isBoat) continue;
      // (shot dead on the move: the bike runs on and falls a moment later)
      if (v.dropT > 0 && !v.driver) {
        v.dropT -= dt;
        if (v.dropT <= 0) topple(g, v, rand() < 0.5 ? -1 : 1);
        continue;
      }
      const S = v.spillHit;
      if (S) { v.spillHit = null; if (this.spill(v, S.kind, S.vx, S.vz, S.k, S.by)) continue; }
      if (!BikeSpills.riding(v)) continue;
      const d = v.driver;
      if (d.dead) { this.spill(v, 'shot', v.vx, v.vz, 0, null); continue; }
      if (v.lowside) { this.spill(v, 'low', v.vx, v.vz, v.speed, null); continue; }
      if (v.speed > 3) this.doors(v);
    }
    // The player's own two-wheeler into an open door: over it too.
    const pv = g.player.vehicle;
    if (pv && pv.leanRide && pv.driver === 'player' && pv.speed > 3) this.doors(pv);
    this.watch(dt);
  }

  // An open car door across a two-wheeler's way.
  doors(v) {
    const g = this.game;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    // (where the bike's front will be at the end of this frame's run)
    const nx = v.x + fx * v.halfL, nz = v.z + fz * v.halfL;
    for (const c of g.vehicles) {
      if (c === v || !c.doors || !c.doors.length || c.def.bike) continue;
      if (Math.abs(c.x - v.x) > 7 || Math.abs(c.z - v.z) > 7) continue;
      for (const dr of c.doors) {
        // (a door standing wide open is seen and gone round: one swinging
        // open, or out, is not; the player's own rides into any)
        if (dr.hood || dr.a < 0.3 || (v.driver !== 'player' && dr.w === 0 && !(dr.hold !== null && dr.a < dr.max * 0.97))) continue;
        const L = dr.z1 - dr.z0, s = dr.s, ch = Math.cos(c.heading), sh = Math.sin(c.heading);
        // hinge and outer edge in the car's frame (x to the left), then the world
        const hx = s * c.halfW, hz = dr.z1;
        const tx = hx + s * Math.sin(dr.a) * L, tz = hz - Math.cos(dr.a) * L;
        const ax = c.x + hx * ch + hz * sh, az = c.z - hx * sh + hz * ch;
        const bx = c.x + tx * ch + tz * sh, bz = c.z - tx * sh + tz * ch;
        if (segDist(nx, nz, ax, az, bx, bz) > 0.32) continue;
        const by = c === g.player.vehicle || c === g.player.lastVehicle ? 'player' : null;
        const sp = v.speed;
        if (v.driver === 'player') {
          const pvx = v.vx, pvz = v.vz;
          g.player.throwOff(v, pvx, pvz, Math.max(7, sp));
          v.vx = pvx * 0.08; v.vz = pvz * 0.08;
          g.hud.toast('Une portière ouverte en travers : par-dessus.');
          this.n.door++;
        } else this.spill(v, 'door', v.vx, v.vz, sp, by);
        // The door takes it: slammed back on its hinge, or torn off.
        if (sp > 7.5 && rand() < 0.45 && c.tearDoor) c.tearDoor(dr, 1 + sp * 0.08);
        else { dr.hold = null; dr.w = -Math.min(9, 2 + sp * 0.6); }
        if (c.dent) c.dent(bx, bz, Math.min(6, 2 + sp * 0.3), true);
        if (g.cam && by) g.cam.shake = Math.max(g.cam.shake || 0, 0.15);
        return;
      }
    }
  }

  // Riders down: dropped from the list once back on, gone or dead.
  watch(dt) {
    for (let i = this.down.length - 1; i >= 0; i--) {
      const e = this.down[i];
      e.t += dt;
      if (e.p.removed || e.p.dead || e.p.inVehicle || e.t > 90 || e.p.brain !== remountBrain) {
        if (e.p.inVehicle === e.v) this.n.remount++;
        this.down.splice(i, 1);
      }
    }
  }
}

// The rider, back on his feet: a moment to come round, then to the bike,
// lifted, and off. Hurt badly, the bike wrecked or gone, a gun out: he
// leaves it.
export function remountBrain(p, dt) {
  const g = p.game, R = p.remount, v = R && R.v, pl = g.player;
  if (!R) { p.brain = null; return; }
  R.t += dt;
  const gone = !v || v.removed || v.dead || v.driver || v.health < v.maxHealth * 0.3 || v.plunge || v.towBy;
  const threat = (g.input.aiming() && !pl.vehicle && dist(p.x, p.z, pl.x, pl.z) < 25) || (p.hurtBy && R.t > 0.5) || pl.vehicle === v;
  if (gone || threat || p.health < 25 || R.t > 45 || dist(p.x, p.z, v.x, v.z) > 30) {
    p.brain = null; p.remount = null;
    // (let go half lifted: it falls back)
    if (v && v.lifted) { v.lifted = false; if (!v.driver) { v.knock = R.lean0 > 0 ? 1 : -1; v.dumpLean = 1.38 * v.knock; } }
    p.state = threat ? 'flee' : 'wander';
    if (threat) { p.threat = { x: pl.x, z: pl.z }; p.timer = 10; }
    return;
  }
  if (R.phase === 'wait') {
    // (dazed: shaking it off, a look at the damage)
    p.speed = 0; p.anim = 'idle';
    p.heading = dampAngle(p.heading, Math.atan2(v.x - p.x, v.z - p.z), 4, dt);
    if (R.t > 1.6) R.phase = 'walk';
    return;
  }
  // Beside the bike, at its saddle.
  const sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
  const gx = v.x + sx * 0.75, gz = v.z + sz * 0.75;
  const d = dist(p.x, p.z, gx, gz);
  if (R.phase === 'walk') {
    if (d > 0.45 && !(d < 1.6 && R.t > 20)) {
      p.speed = 1.4; p.anim = 'walk';
      p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(gx - p.x, gz - p.z), true, 1.2), 8, dt);
      if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
      return;
    }
    // At the bike: out of the physics engine, still lying as it lay.
    const dyn = g.bodies && g.bodies.dyn;
    if (v.dyn && v.dyn.prop && dyn) {
      const up = upOf(v.q);
      v.dumpLean = clamp(Math.acos(clamp(up.y, -1, 1)), 0, 1.45) * (up.side || 1);
      dyn.dropProp(v);
      v.lean = v.dumpLean;
    }
    v.vx = v.vz = 0; v.knock = 0; v.coastT = 0;
    v.lifted = true; // (held by him: out of the engine until he rides off)
    R.phase = 'lift'; R.pickT = 0; R.lean0 = v.dumpLean || 0;
    return;
  }
  if (R.phase === 'lift') {
    // Bent over the bike, heaving it back onto its wheels.
    p.speed = 0; p.anim = 'work';
    p.heading = dampAngle(p.heading, Math.atan2(v.x - p.x, v.z - p.z), 8, dt);
    R.pickT += dt;
    const u = Math.min(1, R.pickT / PICK_T);
    v.dumpLean = R.lean0 * (1 - u * u * (3 - 2 * u));
    v.lean = v.dumpLean;
    if (u < 1) return;
    // On, and away.
    p.brain = null; p.remount = null;
    v.dumpLean = 0; v.lean = 0; v.spilled = 0; v.lifted = false;
    p.inVehicle = v; v.driver = p;
    v.parked = false;
    v.ai = new Driver(v, v.def.cycle ? { mode: 'stop', cruise: rand.range(4.2, 5.8) } : { mode: 'stop' });
    v.ai.departT = rand.range(0.8, 1.6);
    v.ai.reacted = true;
    p.sync();
  }
}

// Which way is up for a body turned by q, and to which side it lies.
const _up = { y: 1, side: 1 };
function upOf(q) {
  // the body's up axis (0, 1, 0) turned by q
  const x = 2 * (q.x * q.y - q.w * q.z), y = 1 - 2 * (q.x * q.x + q.z * q.z), z = 2 * (q.y * q.z + q.w * q.x);
  // its right axis (1, 0, 0), to tell the side it fell to
  const rx = 1 - 2 * (q.y * q.y + q.z * q.z), ry = 2 * (q.x * q.y + q.w * q.z), rz = 2 * (q.x * q.z - q.w * q.y);
  _up.y = y; _up.side = ry > 0 ? 1 : -1;
  void x; void z; void rx; void rz;
  return _up;
}

// A bike standing loose (shot rider, nobody holding it) falls on a side:
// the loose body in the engine is tipped over, the laid one laid down.
function topple(g, v, side) {
  const dyn = g.bodies && g.bodies.dyn;
  v.knock = side; v.dumpLean = 1.38 * side;
  // (standing loose in the engine: taken out, it comes back in going over)
  if (v.dyn && v.dyn.prop && dyn) { const vx = v.dyn.vel.x, vz = v.dyn.vel.z; dyn.dropProp(v); v.vx = vx; v.vz = vz; }
}

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-6;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
