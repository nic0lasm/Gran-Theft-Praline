// Skaters on the squares: on a dry afternoon or evening, one or two young
// people ride skateboards across the open gravel and paving of a square
// near the player, pushing off, carving between people, popping an ollie
// now and then (the board clacks down). The wheels rumble close by. The
// player can take a board like any ride (F; on it the jump key pops an
// ollie); a skater who loses his board goes off on foot, a shot sends
// them pushing away fast.

import { Vehicle } from '../entities/vehicle.js';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { dist, rand, clamp, wrapAngle } from '../util.js';
import { WEATHER } from './weather.js';

// Back on his feet after a bail: picks the board up where it stopped and
// rides on.
function bailBrain(p, dt) {
  const S = p.skateS, v = S && S.v;
  p.anim = 'idle'; p.speed = 0;
  if (!S || !S.bail || !v || v.removed || v.driver) { p.brain = null; p.state = 'wander'; p.timer = 3; return; }
  if (S.bail.t < 2.2 || v.speed > 0.6) { p.heading = Math.atan2(v.x - p.x, v.z - p.z); return; } // (shaking it off)
  const d = dist(p.x, p.z, v.x, v.z);
  if (d > 0.7) {
    p.speed = d > 4 ? 2.6 : 1.4; p.anim = 'walk';
    p.heading = Math.atan2(v.x - p.x, v.z - p.z);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 0.8, true);
    return;
  }
  // Foot on it, and off again.
  p.brain = null; p.skateS = null;
  p.inVehicle = v; v.driver = p;
  p.sync();
}

// Is there open square round (x, z), r metres every way?
function openRound(grid, x, z, r) {
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    for (let k = 1; k <= 2; k++) {
      const px = x + Math.sin(a) * r * k / 2, pz = z + Math.cos(a) * r * k / 2;
      if (grid.type(px, pz) !== T.PLAZA) return false;
    }
  }
  return true;
}

export class Skaters {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.cd = rand.range(8, 16);
    this.rumbleT = 0;
  }

  season() {
    const g = this.game, h = g.sky.time;
    return h > 9.5 && h < 21.5 && WEATHER.rain < 0.08 && WEATHER.wet < 0.3;
  }

  spawn() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 40; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(30, 80);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.PLAZA || !openRound(grid, x, z, 6)) continue;
      if (g.traffic.inView({ x, z }, dist(x, z, g.camera.position.x, g.camera.position.z))) continue;
      let near = false;
      for (const S of this.list) if (dist(S.v.x, S.v.z, x, z) < 15) near = true;
      if (near) continue;
      const v = new Vehicle('skate', x, z, rand() * Math.PI * 2);
      const o = { ...randomOutfit(), handbag: null, shopping: null, bag: null };
      if (rand() < 0.8) { o.female = false; o.lipstick = null; o.hairStyle = rand.pick(['short', 'buzz', 'long', 'curly']); }
      if (o.legs === 'skirt') o.legs = 'pants';
      if (rand() < 0.45) o.hat = rand.pick([0x1d1d1f, 0xc0392b, 0x2c3e50, 0xe6e2d6]);
      const p = new Ped(g, x, z, { outfit: o, persistent: true, name: 'Skateur' });
      p.inVehicle = v; v.driver = p;
      p.sync();
      g.peds.list.push(p);
      g.addVehicle(v);
      this.list.push({ v, p, tx: x, tz: z, cruise: rand.range(3.2, 4.6), ollieT: rand.range(3, 8), fleeT: 0, ctrl: { throttle: 0, steer: 0, handbrake: false } });
      return true;
    }
    return false;
  }

  // A new place to ride to: open square 8 to 25 m off, a clear line to it.
  pickTarget(S) {
    const g = this.game, grid = g.grid, v = S.v;
    for (let k = 0; k < 16; k++) {
      const a = v.heading + rand.range(-1.6, 1.6), r = rand.range(8, 25);
      const x = v.x + Math.sin(a) * r, z = v.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.PLAZA || !openRound(grid, x, z, 2.5)) continue;
      let ok = true;
      for (let s = 1; s < r; s += 1.5) if (grid.type(v.x + Math.sin(a) * s, v.z + Math.cos(a) * s) !== T.PLAZA) { ok = false; break; }
      if (!ok) continue;
      S.tx = x; S.tz = z;
      return true;
    }
    // (boxed in: turn round)
    S.tx = v.x - Math.sin(v.heading) * 10; S.tz = v.z - Math.cos(v.heading) * 10;
    return false;
  }

  release(S, removeAll) {
    const g = this.game;
    if (removeAll) { if (!S.v.removed && g.player.vehicle !== S.v) g.removeVehicle(S.v); return; }
    if (S.p && !S.p.removed) S.p.persistent = false;
  }

  reset() { for (const S of this.list) this.release(S, true); this.list = []; }

  // Shots, a crime: they push off fast the other way and are gone.
  scare(x, z) { for (const S of this.list) if (dist(S.v.x, S.v.z, x, z) < 50) { S.fleeT = 12; S.from = { x, z }; } }

  update(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const S = this.list[i], v = S.v, p = S.p;
      const d = dist(v.x, v.z, pl.x, pl.z);
      // Down after a bail: back up, back to the board.
      if (S.bail && this.bailTick(S, dt)) continue;
      // Board taken, rider hurt or thrown: he is a passer-by again.
      if (v.removed || v.driver !== p || p.dead || p.removed || v.dead) {
        this.release(S, false);
        S.left = true;
      }
      if (S.left) {
        // (the board left lying: tidied away unseen)
        if (v.removed) { this.list.splice(i, 1); continue; }
        if (!v.driver && pl.vehicle !== v && d > 60 && !g.traffic.inView(v, d)) { g.removeVehicle(v); this.list.splice(i, 1); }
        else if (v.driver === 'player' || pl.vehicle === v) { this.list.splice(i, 1); }
        continue;
      }
      if (d > 150 || (S.fleeT > 0 && d > 70 && !g.traffic.inView(v, d)) || (!this.season() && !g.traffic.inView(v, d))) { this.release(S, true); this.list.splice(i, 1); continue; }
      this.ride(S, dt, d);
    }
    // The player's own board: the pop, the landing, the wheels.
    const pv = pl.vehicle, A = g.audio;
    if (pv && pv.def.skate && A && A.ctx) {
      if (pv.ollieT > 0 && !pv.popped) { pv.popped = true; A.noiseBurst(0.04, 1500, 0.12, 1.4, 'bandpass'); }
      if (pv.landed) { pv.popped = false; A.noiseBurst(0.06, 900, 0.2, 1); A.noiseBurst(0.03, 2600, 0.08, 2, 'bandpass'); }
      if (pv.speed > 1 && !(pv.ollieT > 0) && (this.rumbleT -= dt) <= 0) { this.rumbleT = 0.12; A.noiseBurst(0.14, 260 + pv.speed * 40, 0.035 * Math.min(1, pv.speed / 4), 0.6); }
    }
    if (pv && pv.def.skate) pv.landed = false;
    if ((this.cd -= dt) <= 0) {
      this.cd = rand.range(10, 22);
      if (this.list.filter((S) => !S.left).length < 2 && !g.interior && g.police.wanted === 0 && this.season()) this.spawn();
    }
  }

  // A bail: the rider goes on at the board's speed and down; the board
  // shoots on ahead by itself.
  bail(S) {
    const g = this.game, v = S.v, p = S.p, sp = Math.max(0, v.forwardSpeed);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    v.driver = null; p.inVehicle = null;
    v.ollieT = 0; v.airY = v.airP = v.ollieK = 0;
    p.x = v.x; p.z = v.z; p.heading = p.vh = v.heading;
    p.sync(); // (off the board's chassis, into the street)
    p.fly = { vx: fx * sp * 0.85, vy: 0.9 + sp * 0.12, vz: fz * sp * 0.85, spin: (rand() < 0.5 ? -1 : 1) * (2 + sp * 0.35) };
    v.vx = fx * (sp * 0.9 + 0.3); v.vz = fz * (sp * 0.9 + 0.3);
    S.bail = { t: 0, said: false };
    S.ctrl.throttle = 0; S.ctrl.steer = 0; S.ctrl.handbrake = false;
    p.brain = bailBrain; p.skateS = S;
    if (g.stats) g.stats.skateFalls = (g.stats.skateFalls || 0) + 1;
    const A = g.audio, d = dist(v.x, v.z, g.player.x, g.player.z);
    if (A && A.ctx && d < 30) { A.noiseBurst(0.08, 700, 0.2 * (1 - d / 30), 1); A.punch && d < 12 && A.punch(); }
    // (someone close by laughs)
    if (g.speech && d < 40) {
      const L = g.peds.list;
      for (let i = 0; i < L.length; i++) {
        const q = L[i];
        if (q === p || q.inVehicle || q.dead || q.persistent || q.brain || Math.abs(q.x - v.x) > 12 || Math.abs(q.z - v.z) > 12) continue;
        S.laugher = q; break;
      }
    }
  }

  // While down: the board rolls on by itself; returns true while the
  // rider is still busy getting back to it.
  bailTick(S, dt) {
    const g = this.game, v = S.v, p = S.p, B = S.bail;
    B.t += dt;
    if (!v.removed && !v.driver && v.speed > 0.05) {
      v.physics(dt, S.ctrl, g.grid);
      const k = Math.exp(-0.7 * dt); v.vx *= k; v.vz *= k; // (no one on it: it slows on the paving)
    }
    if (!B.said && B.t > 1.6 && g.speech) { B.said = true; g.speech.say(p, 'skateBail', { cd: 2, force: true }); }
    if (S.laugher && B.t > 1.1) { const q = S.laugher; S.laugher = null; if (!q.removed && !q.dead && g.speech) g.speech.say(q, 'skateLaugh', { cd: 4 }); }
    const lost = v.removed || p.dead || p.removed || (v.driver && v.driver !== p) || g.player.vehicle === v || B.t > 30 || S.fleeT > 0;
    if (lost) {
      S.bail = null;
      if (p.brain === bailBrain) { p.brain = null; p.state = 'wander'; p.timer = 3; }
      p.skateS = null;
      return false; // (then released as a passer-by)
    }
    if (v.driver === p) { S.bail = null; p.skateS = null; return false; }
    return true;
  }

  ride(S, dt, d) {
    const g = this.game, grid = g.grid, v = S.v, c = S.ctrl, pl = g.player;
    if (S.fleeT > 0) { S.fleeT -= dt; if (!S.fled && S.from) { S.fled = true; S.tx = v.x + (v.x - S.from.x) * 4; S.tz = v.z + (v.z - S.from.z) * 4; } }
    if (dist(v.x, v.z, S.tx, S.tz) < 2.2) this.pickTarget(S);
    // Steer at the target; slow before the edge of the square.
    const want = Math.atan2(S.tx - v.x, S.tz - v.z);
    let da = wrapAngle(want - v.heading);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const edge = grid.type(v.x + fx * 2.2, v.z + fz * 2.2) !== T.PLAZA && !S.fleeT;
    if (edge) { this.pickTarget(S); da = wrapAngle(Math.atan2(S.tx - v.x, S.tz - v.z) - v.heading); }
    // Someone right ahead (looked for every 0.15 s): swerve round them.
    if ((S.lookT = (S.lookT || 0) - dt) <= 0) {
      S.lookT = 0.15; S.dodge = 0;
      const ax = v.x + fx * 2, az = v.z + fz * 2, L = g.peds.list;
      for (let i = 0; i < L.length; i++) {
        const q = L[i];
        if (q === S.p || q.inVehicle || q.dead || q.rag || q.fly) continue;
        // (stepped right in front of the board at speed: both go down)
        if (v.speed > 2.6 && Math.abs(q.x - v.x - fx * 0.5) < 0.45 && Math.abs(q.z - v.z - fz * 0.5) < 0.45 && !q.persistent && !q.cop) {
          q.fly = { vx: fx * v.speed * 0.5, vy: 0.6, vz: fz * v.speed * 0.5, spin: 1.5 };
          if (g.speech) g.speech.say(q, 'skateHit', { cd: 3, force: true });
          this.bail(S);
          return;
        }
        if (Math.abs(q.x - ax) > 1.6 || Math.abs(q.z - az) > 1.6) continue;
        S.dodge = ((q.x - v.x) * fz - (q.z - v.z) * fx) > 0 ? -1 : 1; break;
      }
      if (!S.dodge && !pl.vehicle && dist(pl.x, pl.z, ax, az) < 1.6) S.dodge = ((pl.x - v.x) * fz - (pl.z - v.z) * fx) > 0 ? -1 : 1;
    }
    const slow = !!S.dodge;
    da += S.dodge * 0.8;
    c.steer = clamp(da * 1.8, -1, 1);
    const sp = v.forwardSpeed, cruise = S.fleeT > 0 ? 6 : S.cruise * (Math.abs(da) > 1 ? 0.6 : 1);
    c.throttle = edge || slow ? (sp > 1.5 ? -0.6 : 0) : sp < cruise - 0.6 ? 1 : 0;
    // An ollie now and then, on a straight.
    c.handbrake = false;
    if ((S.ollieT -= dt) <= 0) {
      S.ollieT = rand.range(4, 12);
      if (sp > 2.4 && Math.abs(da) < 0.3 && !edge) c.handbrake = true;
    }
    v.physics(dt, c, grid);
    // The pop and the clack down, the wheels on the paving.
    const A = g.audio;
    if (A && A.ctx && d < 30) {
      if (c.handbrake) A.noiseBurst(0.04, 1500, 0.1 * (1 - d / 30), 1.4, 'bandpass');
      if (v.landed) { A.noiseBurst(0.06, 900, 0.16 * (1 - d / 30), 1); A.noiseBurst(0.03, 2600, 0.06 * (1 - d / 30), 2, 'bandpass'); }
    }
    // (an ollie landed badly now and then: the board shoots off)
    if (v.landed && rand() < 0.12) { v.landed = false; this.bail(S); return; }
    v.landed = false;
    if (A && A.ctx && d < 12 && v.speed > 1 && !(v.ollieT > 0) && (this.rumbleT -= dt) <= 0) {
      this.rumbleT = 0.12;
      A.noiseBurst(0.14, 260 + v.speed * 40, 0.025 * (1 - d / 12) * Math.min(1, v.speed / 4), 0.6);
    }
  }
}
