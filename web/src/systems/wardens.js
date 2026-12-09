// Parking wardens: on weekdays and Saturdays, by day, a municipal agent
// walks the pavement from one parked car to the next, taps on a handheld
// terminal and now and then slips a ticket under a wiper. The player's own
// car left in the street gets one more often than not, and the fine is
// paid on getting back in (35 €). Aimed at or shots near, the agent runs.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';

export const TICKET_MAT = new THREE.MeshStandardMaterial({ color: 0xf1ead2, roughness: 0.9, side: THREE.DoubleSide });
const TICKET_GEO = new THREE.PlaneGeometry(0.09, 0.15).rotateX(-Math.PI / 2);
export function ticketMesh() { return new THREE.Mesh(TICKET_GEO, TICKET_MAT); }
const FINE = 35;
// (a uniform with a cap: the security wardrobe)
const OUTFIT = { role: 'guard', skin: 0xd9a585, hair: 0x2b1d14, top: 0x9db8d8, bottom: 0x1b2433, shoes: 0x111111, hat: 0x1e2a44, hairStyle: 'short', sleeves: 'long', jacket: 0x1e2a44, legs: 'pants', hood: false };

function walkTo(p, x, z, dt, near, speed = 1.25) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = speed; p.anim = 'walk';
  const want = Math.atan2(x - p.x, z - p.z);
  if (d < 2.5 && p.game.grid.clearPath(p.x, p.z, x, z, 0.3)) {
    p.heading = dampAngle(p.heading, want, 8, dt);
    const k = Math.min(1, speed * dt / d);
    p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.moved = true;
    return false;
  }
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// Can a ticket go on it? A parked car with wipers, not one of the services'.
function ticketable(v) {
  const d = v.def;
  return v.parked && !v.removed && !v.dead && v.wipers && v.wipers.length > 1 && !v.ticket && !v.mission && !d.police && !d.ambulance && !d.fire && !d.bus && !d.tow && !d.garbage && !v.towBy;
}

function wardenBrain(p, dt) {
  const g = p.game, W = g.wardens, S = W.s;
  if (!S || S.p !== p) { p.brain = null; return; }
  S.t += dt;
  if (p.state === 'hands' || S.scared) { W.end(true); return; }
  if (S.phase === 'leave') { p.brain = null; p.persistent = false; p.state = 'wander'; return; }
  const v = S.car;
  if (!v || v.removed || (!v.parked && S.phase !== 'next')) { S.phase = 'next'; S.car = null; }
  if (S.phase === 'next') {
    if (S.t > 300 || S.done >= 9) { S.phase = 'leave'; return; }
    W.pick(S);
    if (!S.car) { S.idle += dt; p.anim = 'idle'; p.speed = 0; if (S.idle > 6) S.phase = 'leave'; return; }
    S.idle = 0; S.phase = 'walk'; S.walkT = 0;
    return;
  }
  if (S.phase === 'walk') {
    S.walkT += dt;
    if (walkTo(p, S.tx, S.tz, dt, 0.35) || S.walkT > 30) {
      if (S.walkT > 30) { S.skip.add(S.car); S.phase = 'next'; return; }
      S.phase = 'look'; S.wt = rand.range(1.2, 2.2);
    }
    return;
  }
  // At the car: a look at the windscreen, then maybe the terminal and a ticket.
  p.speed = 0;
  const want = Math.atan2(v.x - p.x, v.z - p.z);
  p.heading = dampAngle(p.heading, want, 6, dt);
  if (S.phase === 'look') {
    p.anim = 'idle';
    if ((S.wt -= dt) <= 0) {
      const mine = v === g.player.lastVehicle;
      S.skip.add(v);
      if (rand() < (mine ? 0.85 : 0.3)) {
        S.phase = 'write'; S.wt = rand.range(4, 6.5);
        const d = dist(p.x, p.z, g.player.x, g.player.z);
        if (mine && d < 12 && !g.player.vehicle) g.speech && g.speech.say(p, 'wardenYou', { force: true });
        else if (d < 18) g.speech && g.speech.say(p, 'wardenWrite', { cd: 12 });
      } else { S.done++; S.phase = 'next'; }
    }
    return;
  }
  if (S.phase === 'write') {
    p.anim = 'phone';
    if ((S.wt -= dt) <= 0) { S.phase = 'slip'; S.wt = 0.9; }
    return;
  }
  if (S.phase === 'slip') {
    p.anim = 'shake';
    if ((S.wt -= dt) <= 0) { W.ticket(v); S.done++; S.phase = 'next'; }
  }
}

export class Wardens {
  constructor(game) {
    this.game = game;
    this.s = null;
    this.cd = rand.range(30, 70);
    this.tickets = [];
    game.events.on('enterVehicle', (v) => this.pay(v));
  }

  hours() {
    const sk = this.game.sky, h = sk.time;
    return sk.weekday < 6 && h > 9 && h < 19;
  }

  update(dt) {
    const g = this.game, S = this.s;
    if (S) {
      const p = S.p, d = dist(p.x, p.z, g.player.x, g.player.z);
      if (p.removed || d > 160) { this.dispose(); return; }
      if (S.phase !== 'leave' && !S.scared && (p.dead || p.rag || p.fly || (p.brain !== wardenBrain))) { S.scared = true; this.end(true); }
      else if (!S.scared && g.time - (g.weapons.lastShotT ?? -99) < 0.3 && d < 45) { S.scared = true; this.end(true); }
      if (S.phase === 'leave' && d > 90) this.dispose();
      return;
    }
    if ((this.cd -= dt) > 0) return;
    this.cd = rand.range(20, 40);
    if (g.interior || g.police.wanted > 0 || !this.hours()) return;
    if (this.start()) this.cd = rand.range(120, 240);
  }

  // A car to start from, 30-80 m off, and the agent on the pavement
  // beside it, out of sight.
  start() {
    const g = this.game, pl = g.player;
    let best = null, bd = 0;
    for (const v of g.vehicles) {
      if (!ticketable(v)) continue;
      const d = Math.abs(v.x - pl.x) + Math.abs(v.z - pl.z);
      if (d < 30 || d > 80) continue;
      const r = rand();
      if (r > bd) { bd = r; best = v; }
    }
    if (!best) return false;
    const at = this.side(best, 1.4);
    if (!at || g.traffic.inView({ x: at.x, z: at.z }, dist(at.x, at.z, pl.x, pl.z))) return false;
    const p = new Ped(g, at.x, at.z, { outfit: { ...OUTFIT, skin: rand.pick([0xd9a585, 0xb98a68, 0x8a5a3c, 0xe8bfa0]) }, persistent: true, name: 'Agent de surveillance de la voie publique' });
    p.brain = wardenBrain;
    g.peds.list.push(p);
    this.s = { p, phase: 'next', car: null, t: 0, done: 0, idle: 0, skip: new Set(), scared: false, tx: 0, tz: 0, wt: 0, walkT: 0 };
    return true;
  }

  // The point beside a car on its pavement side (off the road if it can).
  side(v, off) {
    const g = this.game, c = Math.cos(v.heading), s = Math.sin(v.heading);
    let any = null;
    for (const k of [1, -1]) {
      const x = v.x + c * k * (v.halfW + off), z = v.z - s * k * (v.halfW + off);
      const t = g.grid.type(x, z);
      if (t === T.BUILD || t === T.WATER || g.grid.blocked(x, z)) continue;
      if (t !== T.ROAD) return { x, z };
      any = any || { x, z };
    }
    return any;
  }

  // The nearest car still to look at within 60 m.
  pick(S) {
    const g = this.game, p = S.p;
    let best = null, bd = 60;
    for (const v of g.vehicles) {
      if (S.skip.has(v) || !ticketable(v)) continue;
      const d = dist(v.x, v.z, p.x, p.z);
      if (d < bd) { bd = d; best = v; }
    }
    S.car = best;
    if (!best) return;
    const at = this.side(best, 0.55);
    if (!at) { S.skip.add(best); S.car = null; return; }
    S.tx = at.x; S.tz = at.z;
  }

  // The ticket under the driver's side wiper (drawn in the batches, so a
  // parked car can still sleep: render/batcher.js).
  ticket(v) {
    const g = this.game, B = g.gfx.batcher;
    if (v.ticket || v.removed || !v.wipers || v.wipers.length < 2) return;
    if (v.rest && v.rest.on) { B.wake(v.mesh); v.rest.on = false; v.rest.n = 0; }
    const m = ticketMesh(), len = v.halfW * 2 * 0.36;
    m.position.set(len * 0.52, 0.014, -0.012); m.rotation.y = rand.range(-0.12, 0.12);
    v.wipers[0].add(m);
    v.ticket = m;
    m.userData.mine = v === g.player.lastVehicle || !!v.playerOwned;
    m.updateMatrixWorld(true);
    if (B.enabled && B.meshOk(m)) B.track(m);
    g.stats.ticketsSeen = (g.stats.ticketsSeen || 0) + 1;
  }

  // The player gets back in a ticketed car: the fine.
  pay(v) {
    const g = this.game;
    if (!v || !v.ticket || !v.ticket.userData.mine) return;
    const m = v.ticket, B = g.gfx.batcher;
    v.ticket = null;
    const e = B.entries && B.entries.get(m);
    if (e) B.untrack(m, e);
    m.removeFromParent();
    const f = Math.min(FINE, Math.max(0, g.money));
    if (f > 0) g.addMoney(-f);
    g.hud.toast(`Un PV sous l’essuie-glace : ${FINE} € d’amende pour stationnement gênant.`);
    g.stats.fines = (g.stats.fines || 0) + 1;
  }

  // Frightened (aimed at, shots, hurt): off at a run.
  end(scared) {
    const S = this.s;
    if (!S) return;
    const p = S.p, pl = this.game.player;
    S.phase = 'leave';
    if (p.brain === wardenBrain) p.brain = null;
    p.persistent = false;
    if (scared && !p.dead) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 9; if (this.game.speech) this.game.speech.say(p, 'aimed', { cd: 2 }); }
    else if (!p.dead) p.state = 'wander';
  }

  scare(x, z) { const S = this.s; if (S && !S.scared && dist(S.p.x, S.p.z, x, z) < 40) { S.scared = true; this.end(true); } }

  dispose() {
    const S = this.s;
    if (!S) return;
    const p = S.p;
    if (S.phase !== 'leave' && !p.dead) this.end(false);
    // (out of sight far away: gone; else left to wander off with the crowd)
    if (!p.removed && dist(p.x, p.z, this.game.player.x, this.game.player.z) > 140) {
      p.remove(); const i = this.game.peds.list.indexOf(p); if (i >= 0) this.game.peds.list.splice(i, 1);
    }
    this.s = null;
  }

  reset() { this.dispose(); this.cd = rand.range(30, 70); }
}
