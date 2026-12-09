// Tow trucks. A wreck left in the street, or a car abandoned in the
// road (its driver fled, the player's own stolen car left behind), is
// taken away after a while: a dépanneuse comes under its amber beacons,
// pulls in past the car, its driver gets out, hooks the wheels on the
// lift, raises them and drives off with the car trailing on its other
// axle. The player can steal the truck (car and all) and tow cars
// himself: back up against one and it is hooked; get out to let it down.

import { spawnUnit, kerbOf, rerouteUnit, noProgress } from './rescue.js';
import { T } from '../world/grid.js';
import * as THREE from 'three';
import { dist, rand, clamp, dampAngle, wrapAngle } from '../util.js';

const MECHANIC = [
  { skin: 0xe0ac87, hair: 0x2b1d14, top: 0x2b3440, jacket: 0xf08a00, bottom: 0x1f2a36, shoes: 0x111111, role: 'worker', sleeves: 'long', legs: 'pants', hairStyle: 'buzz' },
  { skin: 0x8d5a3b, hair: 0x111111, top: 0x2b3440, jacket: 0xf08a00, bottom: 0x1f2a36, shoes: 0x111111, role: 'worker', sleeves: 'long', legs: 'pants', hairStyle: 'buzz', beard: true },
  { skin: 0xc98e6a, hair: 0x4a3426, top: 0x2b3440, jacket: 0xf08a00, bottom: 0x1f2a36, shoes: 0x111111, role: 'worker', sleeves: 'long', legs: 'pants', hat: 0x1d2630 },
];

// The wheel-lift (carModels towArm): a pivot under the back bumper, the
// forks 1.45 m behind it. Angles: folded up, down on the road, lifting.
const PIV_Y = 0.42, REACH = 1.45, STOW = 0.55, DOWN = -0.1, LIFT = 0.2;
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

// Where the forks are (on the road plane) and how high they hold a wheel.
function forks(t, a) {
  const fx = Math.sin(t.heading), fz = Math.cos(t.heading);
  const back = t.halfL - 0.05 + REACH * Math.cos(a);
  return { x: t.x - fx * back, z: t.z - fz * back, lift: Math.max(0, REACH * (Math.sin(a) - Math.sin(DOWN))) };
}

function walkTo(p, x, z, dt, near, speed = 1.6) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = speed; p.anim = speed > 2.2 ? 'run' : 'walk';
  p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(x - p.x, z - p.z), true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// The tow truck's driver on foot: round the back, down on one knee by
// the car's wheels to strap them, then back to the cab.
function mechBrain(p, dt) {
  const g = p.game, S = g.towing.job;
  if (!S || S.mech !== p) { p.brain = null; return; }
  const t = S.t, c = S.c;
  const fx = Math.sin(t.heading), fz = Math.cos(t.heading), lx = fz, lz = -fx;
  if (S.phase === 'walk') {
    // (beside the forks, on the road side)
    const f = forks(t, DOWN);
    const tx = f.x + lx * S.side * 1.25, tz = f.z + lz * S.side * 1.25;
    if (walkTo(p, tx, tz, dt, 0.35) || S.T > 14) { S.phase = 'hook'; S.T = 0; g.towing.lower(S.link); }
    return;
  }
  if (S.phase === 'hook') {
    p.speed = 0; p.anim = S.T < 3.2 ? 'kneel' : 'idle';
    const f = forks(t, DOWN);
    p.heading = dampAngle(p.heading, Math.atan2(f.x - p.x, f.z - p.z), 6, dt);
    return;
  }
  if (S.phase === 'back') {
    const door = t.doorPoint(1);
    if (walkTo(p, door.x, door.z, dt, 0.8) || S.T > 25) {
      p.brain = null; p.speed = 0;
      p.inVehicle = t; t.crew.unshift(p); t.driver = p; p.sync();
      if (t.doors) t.closeDoors();
      S.phase = 'go'; S.T = 0;
    }
  }
}

// The link of a truck (or null), without a closure.
function linkOf(links, t) {
  for (let i = 0; i < links.length; i++) if (links[i].t === t) return links[i];
  return null;
}

export class Towing {
  constructor(game) {
    this.game = game;
    this.job = null;
    this.links = []; // { t, c, end (+1 front, -1 rear hooked), a, aWant, on, drop }
    this.cd = rand.range(20, 40);
    this.scanT = 0;
    this.lastPV = null;
    this.stow = []; // (empty lifts folding back up)
  }

  reset() {
    if (this.job) this.dispose(this.job);
    for (const L of this.links.slice()) this.unhook(L);
    this.links.length = 0;
    this.job = null;
    this.cd = rand.range(20, 40);
  }

  update(dt) {
    const g = this.game;
    this.playerTow();
    if (this.job) { this.tick(this.job, dt); return; }
    if ((this.scanT -= dt) > 0) return;
    this.scanT = 2;
    this.watch(2);
    if ((this.cd -= 2) > 0 || g.interior || g.police.wanted > 0) return;
    const c = this.pick();
    if (c && this.start(c)) this.cd = rand.range(50, 90);
  }

  // How long each car has stood where it is, wrecked or left in the road.
  watch(dt) {
    const g = this.game;
    for (const v of g.vehicles) {
      if (v.towBy || v.isBoat || v.def.bike || v.driver) { v.idleT = 0; continue; }
      if (v.idleAt && Math.abs(v.idleAt.x - v.x) + Math.abs(v.idleAt.z - v.z) < 1) v.idleT = (v.idleT || 0) + dt;
      else { v.idleAt = { x: v.x, z: v.z }; v.idleT = 0; }
    }
  }

  pick() {
    const g = this.game, pl = g.player, grid = g.grid;
    const fb = g.fireBrigade && g.fireBrigade.unit;
    let best = null, bd = 1e9;
    for (const v of g.vehicles) {
      if (v.towBy || v.isBoat || v.def.bike || v.def.bus || v.def.armored || v.def.tow || v.driver || v.removed) continue;
      if (v.mission || v.police || v.rescue || v.playerOwned || v === pl.vehicle || v.crew?.length) continue;
      if (v.upY !== undefined && v.upY < 0.9) continue;
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (d < 20 || d > 110) continue;
      if (v.dead) {
        if (v.wreckFire > 0 || v.burnTimer > 0 || (fb && fb.wreck === v) || (v.idleT || 0) < 25) continue;
      } else {
        if (v.parked || v.speed > 0.3 || (v.idleT || 0) < 50 || grid.type(v.x, v.z) !== T.ROAD) continue;
        if (v === pl.lastVehicle && d < 40) continue;
      }
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  start(c) {
    const g = this.game;
    const kb = kerbOf(g, c);
    const t = spawnUnit(g, 'depanneuse', 0xf2f2f0, c, kb, () => ({ ...rand.pick(MECHANIC) }), 1);
    if (!t) return false;
    t.towTruck = true; t.siren = true;
    t.ai.cruise = 13;
    c.towJob = true;
    this.job = { t, c, phase: 'drive', T: 0, all: 0, mech: null, link: null, side: 1 };
    return true;
  }

  // The pose it ends in: past the car on the side it comes from, its back
  // to the car's nearer end.
  plan(S) {
    const t = S.t, c = S.c;
    const cf = { x: Math.sin(c.heading), z: Math.cos(c.heading) };
    const behind = (t.x - c.x) * cf.x + (t.z - c.z) * cf.z < 0;
    const H = behind ? c.heading : c.heading + Math.PI;
    const hx = Math.sin(H), hz = Math.cos(H);
    const gap = c.halfL + REACH * Math.cos(LIFT) + t.halfL - 0.05;
    S.H = H; S.end = behind ? 1 : -1;
    S.end1 = { x: c.x + hx * gap, z: c.z + hz * gap };
    S.pre = { x: c.x - hx * (c.halfL + 9), z: c.z - hz * (c.halfL + 9) };
    // (by the car on whichever side has road: the left of the way first)
    const lx = hz, lz = -hx, off = c.halfW + t.halfW + 0.7;
    const grid = this.game.grid;
    let side = 1;
    if (grid.type(c.x + lx * off, c.z + lz * off) !== T.ROAD && grid.type(c.x - lx * off, c.z - lz * off) === T.ROAD) side = -1;
    S.mid = { x: c.x + lx * off * side, z: c.z + lz * off * side };
    S.side = side;
  }

  tick(S, dt) {
    const g = this.game, pl = g.player, t = S.t, c = S.c;
    S.T += dt; S.all += dt;
    const m = S.mech;
    // The truck taken, crashed or gone; its driver hurt: the job is over.
    if (t.removed || t.dead || t.driver === 'player') { this.drop(S, t.driver === 'player' ? 'stolen' : null); return; }
    if (m && (m.dead || m.removed || m.rag || m.fly)) { this.drop(S, 'hurt ' + [m.dead, m.removed, !!m.rag, !!m.fly]); return; }
    // The car taken back (or gone) before it is up on the lift.
    if (!S.left && (!S.link || !S.link.on)) {
      if (c.removed || c.driver || (c.towBy && c.towBy !== t)) { this.leave(S); return; }
    }
    if (S.phase === 'drive') {
      if (!t.ai) { this.drop(S, null); return; }
      if (S.T < 0.1 || !S.pre) this.plan(S);
      if ((S.planT = (S.planT || 0) - dt) <= 0) { S.planT = 1; this.plan(S); }
      t.ai.mode = 'follow';
      const dp = dist(t.x, t.z, S.pre.x, S.pre.z), dc = dist(t.x, t.z, c.x, c.z);
      t.ai.target = S.pre;
      t.ai.cruise = dp < 25 ? clamp(dp * 0.5, 2.5, 13) : 13;
      if (dp < 5 || (dc < c.halfL + 12 && S.T > 4)) { this.beginPark(S); return; }
      const dpl = dist(t.x, t.z, pl.x, pl.z);
      if (noProgress(S, dc, dt) && dc > 30 && dpl > 45 && !g.traffic.inView(t, dpl)) rerouteUnit(g, t, c);
      if (S.all > 150) this.leave(S);
      return;
    }
    if (S.phase === 'park') { this.park(S, dt); return; }
    if (S.phase === 'hook') {
      // (the lift goes down under the wheels, then up with the car)
      const L = S.link;
      if (S.T > 3.2 && !L.on && L.a <= DOWN + 0.01) {
        L.on = true; L.aWant = LIFT;
        this.clank(t, 0.8);
        if (g.audio && dist(t.x, t.z, pl.x, pl.z) < 40) g.audio.tone(78, 1.3, 0.06, 'sawtooth', 0, 30);
        if (g.speech) g.speech.say(m, c.dead ? 'towWreck' : 'towHook', { force: true });
        if (c === pl.lastVehicle && dist(c.x, c.z, pl.x, pl.z) < 150) g.hud.toast('Ta voiture part à la fourrière.');
      }
      if (L.on && L.a >= LIFT - 0.01 && S.T > 5) { S.phase = 'back'; S.T = 0; }
      return;
    }
    if (S.phase === 'back') return; // (the driver walks back: his brain)
    if (S.phase === 'go') {
      t.towMove = false;
      if (S.link && !S.link.on) this.removeLink(S.link);
      if (t.ai) { t.ai.mode = 'cruise'; t.ai.cruise = 11; t.ai.departT = 0; }
      S.phase = 'leave'; S.T = 0;
      return;
    }
    if (S.phase === 'leave') {
      const d = dist(t.x, t.z, pl.x, pl.z);
      if (d > 140 || (S.T > 70 && !g.traffic.inView(t, d))) this.dispose(S);
    }
  }

  // Off the traffic's hands: drawn along a curve past the car to its
  // place in front of it, slowing down at the end.
  beginPark(S) {
    const t = S.t;
    this.plan(S);
    S.phase = 'park'; S.T = 0;
    t.towMove = true;
    // (the engine lets go of it at once: we place it now)
    const dyn = this.game.bodies.dyn;
    if (t.dyn && dyn) dyn.demote(t);
    S.p0 = { x: t.x, z: t.z, h: t.heading };
    S.u = 0; S.sp = Math.min(t.speed, 4);
    S.d01 = dist(t.x, t.z, S.mid.x, S.mid.z); S.d12 = dist(S.mid.x, S.mid.z, S.end1.x, S.end1.z);
  }

  park(S, dt) {
    const t = S.t, g = this.game;
    // Two Hermite pieces: from where it is to beside the car, then on to
    // its place, the way pointing along H from the middle on.
    const P1 = S.mid, P2 = S.end1;
    // (u runs 0-1 on the first piece, 1-2 on the second; stepped by the
    // curve's own speed so the truck rolls evenly)
    let r = curve(S, S.u);
    const left = S.u < 1 ? dist(t.x, t.z, P1.x, P1.z) + S.d12 : dist(t.x, t.z, P2.x, P2.z);
    const want = clamp(left * 0.7, 0.6, 4);
    S.sp += clamp(want - S.sp, -3 * dt, 2 * dt);
    S.u = Math.min(2, S.u + S.sp * dt / Math.max(0.5, Math.hypot(r[2], r[3])));
    r = curve(S, S.u);
    const x = r[0], z = r[1], dx = r[2], dz = r[3];
    const ox = t.x, oz = t.z;
    t.x = x; t.z = z;
    if (dx * dx + dz * dz > 1e-6) t.heading = Math.atan2(dx, dz);
    t.vx = (x - ox) / Math.max(dt, 1e-3); t.vz = (z - oz) / Math.max(dt, 1e-3);
    t.steerAngle = clamp(wrapAngle(t.heading - (S.lastH ?? t.heading)) / Math.max(dt, 1e-3) * 0.6, -0.5, 0.5);
    S.lastH = t.heading;
    t.brakeLight = S.sp < want ? 0 : 1;
    if (S.u >= 2) {
      t.vx = t.vz = 0; t.steerAngle = 0; t.heading = S.H;
      // The driver gets out (road side) and walks round the back.
      const m = t.crew.shift();
      t.driver = t.crew[0] || null;
      const p = t.doorPoint(1);
      m.inVehicle = null;
      if (!g.grid.blocked(p.x, p.z)) { m.x = p.x; m.z = p.z; }
      m.heading = m.vh = t.heading;
      if (t.doors) t.openDoor(1, true, 1.2);
      m.state = 'wander'; m.brain = mechBrain;
      S.mech = m;
      S.link = { t, c: S.c, end: S.end, a: t.towArm ? t.towArm.rotation.x : STOW, aWant: STOW, on: false, drop: false };
      this.links.push(S.link);
      S.phase = 'walk'; S.T = 0;
    }
  }

  lower(L) { L.aWant = DOWN; }

  clank(t, vol = 1) {
    const g = this.game, pl = g.player;
    if (!g.audio || dist(t.x, t.z, pl.x, pl.z) > 45) return;
    g.audio.noiseBurst(0.09, 1700, 0.22 * vol, 2.2, 'bandpass');
    g.audio.tone(170, 0.16, 0.05 * vol, 'square');
  }

  // Something went wrong: the driver (if out) walks off, the truck stays.
  drop(S, why) {
    const g = this.game, m = S.mech;
    this.why = why || 'drop';
    if (m && !m.removed && !m.inVehicle) {
      m.brain = null; m.persistent = false; m.speed = 0;
      if (!m.dead && !m.rag) {
        m.state = 'flee'; m.threat = { x: g.player.x, z: g.player.z }; m.timer = 6;
        if (why === 'stolen' && g.speech) g.speech.say(m, 'towStolen', { force: true });
      }
    }
    S.t.towMove = false;
    if (S.c) S.c.towJob = false;
    if (S.link && !S.link.on) this.removeLink(S.link);
    this.job = null;
  }

  // Called off (the car went): it drives away empty.
  leave(S) {
    const t = S.t;
    S.left = true;
    if (S.mech && !S.mech.inVehicle) { S.phase = 'back'; S.T = 0; if (S.link && !S.link.on) { S.link.aWant = STOW; } return; }
    t.towMove = false;
    if (t.ai && t.driver && t.driver !== 'player') { t.ai.mode = 'cruise'; t.ai.cruise = 11; }
    if (S.c) S.c.towJob = false;
    S.phase = 'leave'; S.T = 0;
  }

  dispose(S) {
    const g = this.game, t = S.t;
    const L = linkOf(this.links, t);
    if (L) {
      this.removeLink(L);
      if (L.on && !L.c.removed) {
        if (g.player.lastVehicle === L.c) g.player.lastVehicle = null;
        g.removeVehicle(L.c);
      }
    }
    for (const m of [...(t.crew || []), S.mech]) if (m && !m.removed && (m.inVehicle === t || m.brain === mechBrain)) m.remove();
    if (!t.removed && t.driver !== 'player') g.removeVehicle(t);
    if (S.c) S.c.towJob = false;
    this.job = null;
  }

  // ---- The player at the wheel of a tow truck ---------------------------
  playerTow() {
    const g = this.game, pl = g.player, pv = pl.vehicle;
    if (pv !== this.lastPV) {
      // Out of the truck: the car comes down off the lift.
      const was = this.lastPV;
      const Lw = was && was.def && was.def.tow ? linkOf(this.links, was) : null;
      if (Lw && Lw.on && !Lw.drop) { Lw.drop = true; Lw.aWant = DOWN; this.clank(was); }
      const Lp = pv && pv.def.tow ? linkOf(this.links, pv) : null;
      if (pv && pv.def.tow) pv.siren = false; // (beacons off: the player's now)
      if (pv && pv.def.tow && !(Lp && Lp.on)) g.hud.toast('Dépanneuse : recule contre une voiture pour l’accrocher.');
      this.lastPV = pv;
    }
    if (!pv || !pv.def.tow || pv.dead || linkOf(this.links, pv)) return;
    // Backing up slowly against a car's end: hooked.
    if (pv.forwardSpeed > -0.15 || pv.speed > 3.5) return;
    const f = forks(pv, DOWN);
    const hx = Math.sin(pv.heading), hz = Math.cos(pv.heading);
    for (const c of g.vehicles) {
      if (c === pv || c.towBy || c.isBoat || c.def.bike || c.def.bus || c.def.armored || c.def.tow || c.driver || c.removed) continue;
      if (Math.abs(c.x - f.x) > 6 || Math.abs(c.z - f.z) > 6) continue;
      if (c.upY !== undefined && c.upY < 0.9) continue;
      const cf = { x: Math.sin(c.heading), z: Math.cos(c.heading) };
      const al = cf.x * hx + cf.z * hz;
      if (Math.abs(al) < 0.82) continue;
      // (the end of the car nearer the truck)
      const end = al > 0 ? 1 : -1;
      const ex = c.x + cf.x * c.halfL * end, ez = c.z + cf.z * c.halfL * end;
      if (dist(ex, ez, f.x, f.z) > 1.5) continue;
      if (c.towJob && this.job) this.drop(this.job, null);
      const L = { t: pv, c, end, a: DOWN, aWant: LIFT, on: true, drop: false };
      this.hook(L);
      this.links.push(L);
      this.clank(pv);
      if (g.audio) g.audio.tone(78, 1.1, 0.06, 'sawtooth', 0, 30);
      g.hud.toast('Voiture accrochée. Descends de la dépanneuse pour la poser.');
      return;
    }
  }

  hook(L) {
    const c = L.c;
    c.towBy = L.t;
    c.parked = false;
    if (c.ai) c.ai = null;
    if (c.alarmT > 0) c.alarmT = 0;
  }

  unhook(L) {
    const c = L.c;
    if (c.towBy === L.t) c.towBy = null;
    c.q = null; c.y = 0; c.vx = c.vz = 0;
    if (!c.removed) { c.chassis.position.y = 0; c.sync(); }
    c.idleT = 0;
  }

  removeLink(L) {
    const i = this.links.indexOf(L);
    if (i >= 0) this.links.splice(i, 1);
    if (L.on) this.unhook(L);
    if (L.t.towArm && !L.t.removed) L.t.towArm.rotation.x = STOW;
  }

  // Every frame, after the cars have moved: each lift's arm, and the car
  // on it carried by its hooked end, trailing on its other wheels.
  carry(dt) {
    const g = this.game;
    for (let i = this.links.length - 1; i >= 0; i--) {
      const L = this.links[i], t = L.t, c = L.c;
      if (t.removed || c.removed) {
        this.links.splice(i, 1);
        if (L.on) this.unhook(L);
        // (a car left hanging on a truck that went: it goes too, unseen)
        if (t.removed && L.on && !c.removed && c !== g.player.vehicle) g.removeVehicle(c);
        continue;
      }
      // A truck that blew up, or rolled over: the car drops off.
      if (t.dead || (t.upY !== undefined && t.upY < 0.5)) { L.drop = true; L.aWant = DOWN; L.a = DOWN; }
      // (somebody got in: it comes off at once)
      if (L.on && c.driver) { this.links.splice(i, 1); this.unhook(L); this.stow.push(t); continue; }
      const rate = L.on && !L.drop ? 0.25 : 0.55;
      L.a += clamp(L.aWant - L.a, -dt * rate, dt * rate);
      if (t.towArm) t.towArm.rotation.x = L.a;
      if (!L.on) continue;
      if (!c.towBy) this.hook(L);
      const f = forks(t, L.a);
      const ex = f.x, ez = f.z;
      let ux = c.x - ex, uz = c.z - ez;
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul; uz /= ul;
      const th = Math.asin(Math.min(0.5, f.lift / (2 * c.halfL)));
      const hh = c.halfL * Math.cos(th);
      const nx = ex + ux * hh, nz = ez + uz * hh;
      const k = 1 / Math.max(dt, 1e-3);
      c.vx = (nx - c.x) * k; c.vz = (nz - c.z) * k;
      c.x = nx; c.z = nz;
      c.heading = L.end > 0 ? Math.atan2(-ux, -uz) : Math.atan2(ux, uz);
      c.y = f.lift / 2;
      c.q = (c.q || new THREE.Quaternion()).setFromEuler(_e.set(-L.end * th, c.heading, 0));
      // Let down: off the lift and back on its four wheels.
      if (L.drop && L.a <= DOWN + 0.01) {
        this.links.splice(i, 1);
        this.unhook(L);
        if (t.towArm) L.aWant = STOW;
        this.stow.push(t);
      }
    }
    // Empty lifts folding back up.
    for (let i = this.stow.length - 1; i >= 0; i--) {
      const t = this.stow[i];
      if (t.removed || !t.towArm || linkOf(this.links, t)) { this.stow.splice(i, 1); continue; }
      t.towArm.rotation.x = Math.min(STOW, t.towArm.rotation.x + dt * 0.55);
      if (t.towArm.rotation.x >= STOW) this.stow.splice(i, 1);
    }
  }
}

// The parking curve: from where the truck stopped to beside the car, then
// on to its place (u 0-1, 1-2).
function curve(S, u) {
  const P0 = S.p0, P1 = S.mid, P2 = S.end1, hx = Math.sin(S.H), hz = Math.cos(S.H);
  if (u < 1) {
    const k = S.d01 * 1.1;
    return herm(P0.x, P0.z, Math.sin(P0.h) * k, Math.cos(P0.h) * k, P1.x, P1.z, hx * k, hz * k, u);
  }
  const k = S.d12 * 1.1;
  return herm(P1.x, P1.z, hx * k, hz * k, P2.x, P2.z, hx * k, hz * k, Math.min(1, u - 1));
}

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
