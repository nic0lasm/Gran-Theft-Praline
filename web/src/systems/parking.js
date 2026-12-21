// Drivers who park. Now and then a car in the traffic near the player
// slows down with its right indicator on, finds a free place along the
// kerb and parks in it: straight in when the place behind is open, else
// the way it is done in town, past the place, stop, and back in with the
// wheel turned (the driver looking over his shoulder). Engine off, the
// driver gets out on the road side, walks round the front to the pavement,
// turns and locks it (two flashes and a chirp), and goes about his day;
// the car is one of the parked cars from then on. Anyone in the way holds
// the manoeuvre (a hoot after a while); too long, and it drives on.

import { leaveCar } from './roadRage.js';
import { T } from '../world/grid.js';
import { dist, rand, clamp, dampAngle, wrapAngle } from '../util.js';

const KINDS = { citadine: 1, berline: 1, utilitaire: 1, sportive: 1 };
const KERB = 1.35; // (the parked car's middle from the road edge, plus its width over 1.8 m)
const ROAD = (t) => t !== T.ROAD;

// Cubic Hermite: point and tangent at u (into HM).
const HM = [0, 0, 0, 0];
function herm(x0, z0, mx0, mz0, x1, z1, mx1, mz1, u) {
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const d00 = 6 * u2 - 6 * u, d10 = 3 * u2 - 4 * u + 1, d01 = -6 * u2 + 6 * u, d11 = 3 * u2 - 2 * u;
  HM[0] = h00 * x0 + h10 * mx0 + h01 * x1 + h11 * mx1; HM[1] = h00 * z0 + h10 * mz0 + h01 * z1 + h11 * mz1;
  HM[2] = d00 * x0 + d10 * mx0 + d01 * x1 + d11 * mx1; HM[3] = d00 * z0 + d10 * mz0 + d01 * z1 + d11 * mz1;
  return HM;
}

function walkTo(p, x, z, dt, near, speed = 1.45) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; return true; }
  p.speed = speed; p.anim = 'walk';
  const want = Math.atan2(x - p.x, z - p.z);
  // (round his own car: straight, the grid knows nothing of cars)
  if (d < 6 && p.game.grid.clearPath(p.x, p.z, x, z, 0.25)) {
    p.heading = dampAngle(p.heading, want, 8, dt);
    const k = Math.min(1, speed * dt / d);
    p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.moved = true;
    return false;
  }
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// Out of his parked car: round the front to the pavement, the key at
// arm's length to lock it, then off.
function parkerBrain(p, dt) {
  const g = p.game, P = p.parker, v = P.v;
  P.t += dt;
  const scared = p.hurtBy || p.health < P.h0 - 4 || (g.input.aiming() && !g.player.vehicle && dist(p.x, p.z, g.player.x, g.player.z) < 20);
  if (scared || v.removed || v.driver || P.t > 30) { p.brain = null; p.parker = null; p.anim = 'walk'; return; }
  if (P.phase === 0) { if (walkTo(p, P.a.x, P.a.z, dt, 0.35)) P.phase = 1; return; }
  if (P.phase === 1) { if (walkTo(p, P.b.x, P.b.z, dt, 0.35)) { P.phase = 2; P.t2 = 0; } return; }
  // Turned to the car, the key held out at it.
  p.speed = 0;
  p.heading = p.vh = dampAngle(p.heading, Math.atan2(v.x - p.x, v.z - p.z), 9, dt);
  P.t2 += dt;
  p.anim = P.t2 > 0.35 && P.t2 < 1.2 ? 'hail' : 'idle';
  if (P.t2 > 0.7 && !P.locked) {
    P.locked = true;
    v.blink = 2; v.lockT = 1.15;
    const dp = dist(v.x, v.z, g.player.x, g.player.z);
    if (g.audio && dp < 30) { const k = 0.05 * (1 - dp / 30); g.audio.tone(2100, 0.07, k, 'square'); g.audio.tone(2100, 0.07, k, 'square', 0.13); }
  }
  if (P.t2 > 1.5) { p.brain = null; p.parker = null; p.state = 'wander'; p.anim = 'walk'; }
}

export class Parking {
  constructor(game) {
    this.game = game;
    this.cd = rand.range(10, 20);
    this.job = null;
    this.locks = [];
  }

  reset() {
    if (this.job) this.abort(this.job);
    this.job = null;
    this.cd = rand.range(10, 20);
  }

  update(dt) {
    const g = this.game;
    // (the two flashes of a car being locked)
    for (let i = this.locks.length - 1; i >= 0; i--) {
      const v = this.locks[i];
      if ((v.lockT -= dt) <= 0 || v.driver) { if (!v.driver) v.blink = 0; v.lockT = 0; this.locks.splice(i, 1); }
    }
    const S = this.job;
    if (S) { this.step(S, dt); return; }
    if ((this.cd -= dt) > 0) return;
    this.cd = rand.range(6, 12);
    if (g.interior || g.police.wanted > 1) return;
    this.start();
  }

  start() {
    const g = this.game, pl = g.player, tr = g.traffic;
    const per = g.world.bellecour && g.world.bellecour.perimeter;
    let tries = 0;
    for (const v of g.vehicles) {
      if (!KINDS[v.type] || !v.ai || v.ai.mode !== 'cruise' || v.parked || v.dead || v.removed || v.mission || v.rescue || v.police || v.isPolice || v.hailed || v.towMove || v.parkMove || v.delivery || v.playerOwned || v.crew?.length) continue;
      const d = v.driver;
      if (!d || d === 'player' || d.dead || d.inVehicle !== v || v === pl.vehicle) continue;
      if (v.ai.passing || v.ai.pullOver || v.ai.hurryT > 0 || v.speed < 2 || v.speed > 11) continue;
      const dp = dist(v.x, v.z, pl.x, pl.z);
      if (dp < 15 || dp > 85) continue;
      if (per && per.active && per.near(v.x, v.z, 30)) continue;
      // (seen ones first: that's the point)
      if (!tr.inView(v, dp) && rand() < 0.7) continue;
      if (++tries > 4) break;
      const spot = this.findSpot(v);
      if (!spot) continue;
      this.job = { v, spot, phase: 'seek', T: 0, holdT: 0, hoots: 0, cruise0: v.ai.cruise };
      v.ai.cruise = Math.min(v.ai.cruise, 6.5);
      return;
    }
  }

  // A free place along the right-hand kerb 16-40 m ahead: road wide
  // enough for a parking lane and a lane to drive in, a straight kerb (no
  // junction, no build-out), no traffic light near, nobody in it.
  findSpot(v) {
    const g = this.game, grid = g.grid, world = g.world;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
    const hl = v.halfL, off = KERB + v.halfW - 0.9;
    const fur = world.furniture, sig = fur && fur.items && fur.items.signal;
    for (let a = 16; a <= 40; a += 2) {
      const px = v.x + fx * a, pz = v.z + fz * a;
      if (grid.type(px, pz) !== T.ROAD) return null; // (the street ends or turns before)
      const rd = grid.rayDistance(px, pz, rx, rz, 9, 0.2, ROAD);
      if (rd < off + 0.2 || rd > 7.5) continue;
      const ld = grid.rayDistance(px, pz, -rx, -rz, 12, 0.25, ROAD);
      if (rd + ld < 6.2) continue;
      let cx = px + rx * (rd - off), cz = pz + rz * (rd - off);
      if ((world.lanes || []).some((L) => cx >= L.x0 && cx <= L.x1 && cz >= L.z0 && cz <= L.z1)) continue;
      // The kerb straight along the place (the grid's edge distances are
      // coarse: their mean puts the car at its distance from the kerb).
      let ok = true, sum = 0, lo = 99, hi = -99, n = 0;
      for (let s = -hl - 1; s <= hl + 1; s += 1) {
        const qx = cx + fx * s, qz = cz + fz * s;
        if (grid.type(qx, qz) !== T.ROAD) { ok = false; break; }
        const e = grid.distE(qx, qz);
        sum += e; n++; if (e < lo) lo = e; if (e > hi) hi = e;
      }
      const mean = n ? sum / n : 0;
      if (!ok || hi - lo > 1.5 || Math.abs(mean - off) > 0.9) continue;
      cx += rx * (mean - off); cz += rz * (mean - off);
      if (sig && sig.some((s) => Math.abs(s.x - cx) < 10 && Math.abs(s.z - cz) < 10)) continue;
      // (the cars parked along the kerbs, near or far: systems/parkedCars.js)
      if (g.parkedCars && g.parkedCars.occupied(cx, cz, hl)) continue;
      // Who is where along it: free place, and what is in front and behind.
      let front = 99, back = 99, laneBusy = false;
      for (const o of g.vehicles) {
        if (o === v || o.removed) continue;
        const dx = o.x - cx, dz = o.z - cz;
        if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
        const al = dx * fx + dz * fz, lat = dx * rx + dz * rz;
        const r = o.halfL || 1;
        if (Math.abs(lat) < v.halfW + (o.halfW || 0.5) + 0.25) {
          if (Math.abs(al) < hl + r + 0.7) { ok = false; break; }
          if (al > 0) front = Math.min(front, al - r - hl);
          else back = Math.min(back, -al - r - hl);
        } else if (lat < -1 && lat > -5 && al > -4 && al < hl * 2 + 9) laneBusy = true;
      }
      if (!ok) continue;
      for (const p of g.peds.list) {
        if (Math.abs(p.x - cx) > 8 || Math.abs(p.z - cz) > 8) continue;
        const dx = p.x - cx, dz = p.z - cz;
        if (Math.abs(dx * fx + dz * fz) < hl + 1 && Math.abs(dx * rx + dz * rz) < v.halfW + 0.6) { ok = false; break; }
      }
      if (!ok) continue;
      // Straight in when the place is open behind; backed in otherwise
      // (from alongside where the car in front is, or would be).
      const rev = back < v.halfL * 2 + 4;
      if (rev && laneBusy) continue;
      return { x: cx, z: cz, h: v.heading, fx, fz, rx, rz, rev, off };
    }
    return null;
  }

  // The car's own driving in the seek phase; then drawn along a curve.
  step(S, dt) {
    const g = this.game, v = S.v, pl = g.player;
    S.T += dt;
    const d = v.driver;
    if (v.removed || v.dead || !d || d === 'player' || d.dead || d.inVehicle !== v || v === pl.vehicle || g.police.wanted > 1 ||
      (v.ai && v.ai.mode !== (S.phase === 'seek' ? 'cruise' : 'park'))) { this.abort(S); return; }
    const sp = S.spot;
    if (S.phase === 'seek') {
      v.blink = -1;
      // The point it drives to: the place itself, or alongside in front.
      const tx = sp.rev ? sp.x + sp.fx * (v.halfL * 2 + 1.2) - sp.rx * 2.35 : sp.x, tz = sp.rev ? sp.z + sp.fz * (v.halfL * 2 + 1.2) - sp.rz * 2.35 : sp.z;
      const al = (tx - v.x) * sp.fx + (tz - v.z) * sp.fz;
      const off = Math.abs(wrapAngle(v.heading - sp.h));
      if (off > 0.45 || al < (sp.rev ? 3 : 6) || S.T > 25) { this.abort(S); return; }
      // (slowing down as it comes)
      v.ai.cruise = clamp(al * 0.45, 3, 6.5);
      if (al < (sp.rev ? 11 : 13)) this.take(S, tx, tz);
      return;
    }
    // Kinematic: anyone in the way holds it.
    if (this.blocked(S)) {
      S.holdT += dt; S.sp = Math.max(0, S.sp - dt * 4);
      if (S.holdT > 3 + S.hoots * 3 && S.hoots < 2) {
        S.hoots++;
        const dp = dist(v.x, v.z, pl.x, pl.z);
        if (g.audio && dp < 40) { const k = 0.08 * (1 - dp / 40); g.audio.tone(392, 0.25, k, 'square'); g.audio.tone(311, 0.25, k * 0.8, 'square'); }
        if (g.speech && dp < 14) g.speech.say(d, 'parkHoot', { cd: 4 });
      }
      if (S.holdT > 11) { this.abort(S); return; }
    } else S.holdT = Math.max(0, S.holdT - dt);
    if (S.phase === 'wait') {
      v.vx = v.vz = 0; v.brakeLight = 1;
      if (S.T > 0.8 && S.holdT === 0) { this.curve(S, v.x, v.z, v.heading, sp.x, sp.z, true); S.phase = 'back'; S.T = 0; }
      return;
    }
    if (S.phase === 'in' || S.phase === 'back') {
      const rev = S.phase === 'back';
      const left = S.len * (1 - S.u);
      const want = S.holdT > 0 ? 0 : clamp(left * (rev ? 0.9 : 0.7), 0.35, rev ? 1.3 : S.sp0);
      S.sp += clamp(want - S.sp, -3.5 * dt, 1.6 * dt);
      const ox = v.x, oz = v.z, oh = v.heading;
      let r = herm(S.x0, S.z0, S.mx0, S.mz0, S.x1, S.z1, S.mx1, S.mz1, S.u);
      S.u = Math.min(1, S.u + S.sp * dt / Math.max(0.5, Math.hypot(r[2], r[3])));
      r = herm(S.x0, S.z0, S.mx0, S.mz0, S.x1, S.z1, S.mx1, S.mz1, S.u);
      v.x = r[0]; v.z = r[1];
      if (r[2] * r[2] + r[3] * r[3] > 1e-6) v.heading = rev ? Math.atan2(-r[2], -r[3]) : Math.atan2(r[2], r[3]);
      const id = 1 / Math.max(dt, 1e-3);
      v.vx = (v.x - ox) * id; v.vz = (v.z - oz) * id;
      // The front wheels turned the way the curve bends.
      const ds = Math.hypot(v.x - ox, v.z - oz) * (rev ? -1 : 1), dh = wrapAngle(v.heading - oh);
      const st = Math.abs(ds) > 1e-4 ? clamp(Math.atan(v.def.len * 0.62 * dh / ds), -0.6, 0.6) : v.steerAngle || 0;
      v.steerAngle = (v.steerAngle || 0) + (st - (v.steerAngle || 0)) * Math.min(1, dt * 6);
      v.brakeLight = S.sp > want + 0.05 || S.holdT > 0 ? 1 : 0;
      if (S.u >= 1) {
        v.vx = v.vz = 0;
        if (rev) { S.phase = 'done'; S.T = 0; }
        else if (sp.rev && S.phase === 'in') { S.phase = 'wait'; S.T = 0; }
        else { S.phase = 'done'; S.T = 0; }
      }
      return;
    }
    if (S.phase === 'done') {
      // Wheel straightened, handbrake, engine off: out.
      v.vx = v.vz = 0; v.brakeLight = S.T < 0.6 ? 1 : 0;
      v.steerAngle = (v.steerAngle || 0) * Math.max(0, 1 - dt * 3);
      v.blink = S.T < 0.8 ? -1 : 0;
      if (S.T > 1.6) this.finish(S);
    }
  }

  // Off the traffic's hands from where it is to (x1, z1), along the kerb.
  take(S, x1, z1) {
    const g = this.game, v = S.v;
    v.parkMove = true;
    v.ai.mode = 'park';
    const dyn = g.bodies && g.bodies.dyn;
    if (v.dyn && dyn) dyn.demote(v);
    S.sp0 = clamp(v.speed, 2, 6.5); S.sp = S.sp0;
    this.curve(S, v.x, v.z, v.heading, x1, z1, false);
    S.phase = 'in'; S.T = 0;
  }

  curve(S, x0, z0, h0, x1, z1, rev) {
    const sp = S.spot, L = dist(x0, z0, x1, z1), k = L * 1.1;
    const s = rev ? -1 : 1;
    // (backing in: the tangents point backwards along the kerb)
    const h0x = rev ? sp.fx : Math.sin(h0), h0z = rev ? sp.fz : Math.cos(h0);
    S.x0 = x0; S.z0 = z0; S.mx0 = s * h0x * k; S.mz0 = s * h0z * k;
    S.x1 = x1; S.z1 = z1; S.mx1 = s * sp.fx * k; S.mz1 = s * sp.fz * k;
    S.len = L; S.u = 0;
    if (rev) S.sp = 0;
  }

  // Someone (the player, a passer-by, another car) on the next few metres.
  blocked(S) {
    const g = this.game, v = S.v, pl = g.player;
    if (S.phase === 'done') return false;
    const rev = S.phase === 'back' || S.phase === 'wait';
    const fx = Math.sin(v.heading) * (rev ? -1 : 1), fz = Math.cos(v.heading) * (rev ? -1 : 1);
    const reach = v.halfL + 2.2, w = v.halfW + 0.45;
    const hit = (x, z, r) => {
      const dx = x - v.x, dz = z - v.z;
      const al = dx * fx + dz * fz;
      return al > 0 && al < reach + r && Math.abs(dx * fz - dz * fx) < w + r;
    };
    // (people on the pavement beside it are not in the way)
    const grid = g.grid;
    if (!pl.vehicle && !pl.dead && grid.type(pl.x, pl.z) === T.ROAD && hit(pl.x, pl.z, 0.3)) return true;
    if (pl.vehicle && pl.vehicle !== v && hit(pl.vehicle.x, pl.vehicle.z, pl.vehicle.halfW)) return true;
    for (const p of g.peds.list) if (!p.inVehicle && !p.dead && Math.abs(p.x - v.x) < 8 && Math.abs(p.z - v.z) < 8 && hit(p.x, p.z, 0.3) && grid.type(p.x, p.z) === T.ROAD) return true;
    for (const o of g.vehicles) {
      if (o === v || o.removed || Math.abs(o.x - v.x) > 12 || Math.abs(o.z - v.z) > 12) continue;
      if (hit(o.x, o.z, Math.min(o.halfW || 0.5, o.halfL || 0.5) * 0.9)) return true;
    }
    return false;
  }

  finish(S) {
    const g = this.game, v = S.v, sp = S.spot;
    v.parkMove = false;
    v.steerAngle = 0; v.vx = v.vz = 0;
    const p = leaveCar(g, v, 'calm');
    v.parked = true; v.ai = null; v.blink = 0; v.parkedT = g.time;
    this.job = null;
    this.cd = rand.range(20, 45);
    if (!p) return;
    // Round the front, to the pavement beside the bonnet.
    const fr = v.halfL + 0.75;
    p.brain = parkerBrain;
    p.parker = {
      v, t: 0, phase: 0, locked: false, h0: p.health,
      a: { x: v.x + sp.fx * fr - sp.rx * (v.halfW + 0.55), z: v.z + sp.fz * fr - sp.rz * (v.halfW + 0.55) },
      b: { x: v.x + sp.fx * (fr - 0.4) + sp.rx * (sp.off + 1.1), z: v.z + sp.fz * (fr - 0.4) + sp.rz * (sp.off + 1.1) },
    };
    if (g.grid.blocked(p.parker.b.x, p.parker.b.z)) { p.parker.b.x = v.x + sp.fx * fr + sp.rx * (v.halfW + 0.5); p.parker.b.z = v.z + sp.fz * fr + sp.rz * (v.halfW + 0.5); }
    this.locks.push(v);
    v.lockT = 9; // (until the driver locks it: see parkerBrain)
  }

  // Back to the traffic as it was.
  abort(S) {
    const v = S.v;
    v.parkMove = false;
    if (v.ai) {
      if (v.ai.mode === 'park') v.ai.mode = 'cruise';
      v.ai.cruise = S.cruise0;
    }
    if (v.blink === -1) v.blink = 0;
    this.job = null;
    this.cd = rand.range(8, 16);
  }

  // Shots and the like: whoever is parking just drives on.
  scare() {
    if (this.job && this.job.phase !== 'done') this.abort(this.job);
  }
}
