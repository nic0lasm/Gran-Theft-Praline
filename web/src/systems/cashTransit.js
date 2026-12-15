// Cash in transit. On weekdays in shop hours an armoured van now and then
// pulls up by a bank's cash machine near the player, hazards on: one
// guard stays by the back door watching the street, the other carries a
// grey case to the machine, refills it (a few seconds at the wall) and
// carries it back; both get in and drive on. The case is worth taking:
// the carrier killed or knocked down drops the cash in it. A gun aimed at
// either of them, shots near, a guard hurt: both draw and fight back,
// and it is a serious crime.

import * as THREE from 'three';
import { spawnUnit, kerbOf, noProgress, rerouteUnit } from './rescue.js';
import { Driver } from './traffic.js';
import { dist, rand, clamp, dampAngle } from '../util.js';

const OUTFIT = { role: 'guard', skin: 0xd9a585, hair: 0x2b1d14, top: 0x2b2f36, bottom: 0x1b1e24, shoes: 0x111111, hat: 0x1b1e24, hairStyle: 'short', sleeves: 'long', jacket: 0x23272e, legs: 'pants', hood: false };
const SKINS = [0xd9a585, 0xc98e6a, 0x8d5a3b, 0xe0ac87, 0x6b4430];
const PAINT = 0xd9dcdf;

function walkTo(p, x, z, dt, near, speed = 1.5) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; return true; }
  p.speed = speed; p.anim = speed > 2.2 ? 'run' : 'walk';
  const want = Math.atan2(x - p.x, z - p.z);
  if (d < 4 && p.game.grid.clearPath(p.x, p.z, x, z, 0.25)) {
    p.heading = dampAngle(p.heading, want, 8, dt);
    const k = Math.min(1, speed * dt / d);
    p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.moved = true;
    return false;
  }
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// A guard on foot: his part of the round is driven by CashTransit; this
// only keeps the passer-by logic off him (and fights once alerted).
function guardBrain(p, dt) {
  const g = p.game, pl = g.player;
  if (!p.fightOn) { if (!p.anim) p.anim = 'idle'; return; }
  p.speed = 0; p.anim = 'aim';
  if (pl.dead) { p.anim = 'idle'; return; }
  const d = dist(p.x, p.z, pl.x, pl.z);
  const los = d < 60 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
  const face = Math.atan2(pl.x - p.x, pl.z - p.z);
  if (!los || d > 28) {
    // (lost sight of him: a few steps his way, not a hunt)
    if (d > 45) { p.anim = 'idle'; return; }
    p.speed = 3.2; p.anim = 'run';
    p.heading = dampAngle(p.heading, p.steerFree(face, true, 2), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  } else {
    const cs = d < 5 ? null : g.cover.aiUpdate(p, dt, pl.x, pl.z);
    if (cs === 'move' || cs === 'duck') return;
    p.heading = dampAngle(p.heading, face, 10, dt);
    if (!cs && p.suppT > 0.7) { p.anim = 'cover'; p.shootCd = Math.max(p.shootCd || 0, 0.3); }
  }
  if (los && d < 40) {
    p.shootCd = (p.shootCd ?? rand.range(0.4, 1)) - dt;
    if (p.shootCd <= 0) {
      p.shootCd = rand.range(0.45, 1.1);
      p.heading = face;
      g.weapons.npcShoot(p, pl, 0.22 * clamp(1.35 - d / 40, 0.3, 1.1));
    }
  }
}

guardBrain.armed = (p) => !!p.fightOn;

export class CashTransit {
  constructor(game) {
    this.game = game;
    this.s = null;
    this.cd = rand.range(60, 120);
  }

  reset() {
    if (this.s) this.dispose(this.s);
    this.s = null;
    this.cd = rand.range(60, 120);
  }

  update(dt) {
    const g = this.game, S = this.s;
    if (S) { this.step(S, dt); return; }
    if ((this.cd -= dt) > 0) return;
    this.cd = rand.range(20, 40);
    const h = g.sky.time;
    if (g.interior || g.police.wanted > 0 || (g.missions && g.missions.active) || h < 8.5 || h > 18.5 || (g.sky.weekday ?? 0) > 5) return;
    this.start();
  }

  start() {
    const g = this.game, pl = g.player, atms = g.world.atms || [];
    const picks = atms.filter((a) => { const d = dist(a.x, a.z, pl.x, pl.z); return !a.out && d > 35 && d < 110; });
    if (!picks.length) return false;
    const a = rand.pick(picks);
    const kb = kerbOf(g, { x: a.x + a.nx * 3, z: a.z + a.nz * 3 });
    if (!kb || dist(kb.x, kb.z, a.x, a.z) > 12) return false;
    const v = spawnUnit(g, 'fourgon', PAINT, a, kb, () => ({ ...OUTFIT, skin: rand.pick(SKINS) }), 2);
    if (!v) return false;
    v.siren = false; v.rescue = true;
    v.ai.cruise = 10;
    const [carrier, guard] = v.crew;
    for (const p of v.crew) { p.armedGuard = true; p.h0 = p.health; }
    this.s = { v, a, kb, carrier, guard, phase: 'drive', T: 0, t: 0, cash: Math.round(rand.range(1500, 4500) / 50) * 50, hasCase: true };
    this.cd = rand.range(150, 260);
    return true;
  }

  step(S, dt) {
    const g = this.game, pl = g.player, v = S.v, a = S.a, C = S.carrier, G = S.guard;
    S.T += dt; S.t += dt;
    // The case falls with its carrier.
    if (S.hasCase && (C.dead || C.rag || C.fly || C.removed) && !C.inVehicle) this.dropCase(S);
    if (S.phase === 'fight') {
      // Over once the player is far, or both are down.
      const up = [C, G].filter((p) => !p.dead && !p.removed);
      if (!up.length || dist(pl.x, pl.z, v.x, v.z) > 90 || pl.dead || S.T > 120) this.release(S);
      return;
    }
    if (S.phase !== 'drive' && S.phase !== 'leave' && this.alarmed(S)) { this.fight(S); return; }
    if (S.phase === 'drive') {
      if (v.removed || v.dead || !v.ai || v.driver !== C || C.dead) { this.dispose(S); return; }
      const d = dist(v.x, v.z, S.kb.x, S.kb.z);
      if ((v.ai.pathT || 0) <= 0) v.ai.target = S.kb;
      if (noProgress(S, d, dt) && d > 30 && dist(v.x, v.z, pl.x, pl.z) > 45 && !g.traffic.inView(v, d)) rerouteUnit(g, v, S.kb);
      v.ai.cruise = d < 40 ? Math.max(3.5, d * 0.3) : 10;
      if (S.t > 120) { this.dispose(S); return; }
      if (d < 6 + v.speed * 0.5 || (d < 18 && v.speed < 0.6 && S.T > 15)) {
        v.ai.mode = 'stop'; v.ai.departT = 0;
        if (v.speed < 0.6) this.out(S);
      }
      return;
    }
    v.blink = 2;
    const door = { x: a.x + a.nx * 0.65, z: a.z + a.nz * 0.65 };
    const back = this.backOf(v);
    if (S.phase === 'toAtm') {
      this.watch(G, back, dt);
      C.anim = 'walk';
      if (walkTo(C, door.x, door.z, dt, 0.35) || S.T > 30) { S.phase = 'refill'; S.T = 0; S.dur = rand.range(6, 9); }
      return;
    }
    if (S.phase === 'refill') {
      this.watch(G, back, dt);
      C.speed = 0; C.anim = 'atm';
      C.heading = C.vh = dampAngle(C.heading, Math.atan2(-a.nx, -a.nz), 9, dt);
      if (S.T > S.dur) {
        S.phase = 'toVan'; S.T = 0;
        // (a false card mouth on it: the convoy finds it, atmRaid.js)
        if (g.atmRaid && g.atmRaid.skims.has(a.key)) g.atmRaid.found(a, 'transit');
      }
      return;
    }
    if (S.phase === 'toVan') {
      this.watch(G, back, dt);
      C.anim = 'walk';
      if (walkTo(C, back.x, back.z, dt, 0.6) || S.T > 30) { S.phase = 'board'; S.T = 0; }
      return;
    }
    if (S.phase === 'board') {
      // In by the side, the van off.
      for (const p of [C, G]) { p.brain = null; p.inVehicle = v; }
      v.crew = [C, G]; v.driver = C;
      this.caseOn(S, false);
      v.ai = new Driver(v, { mode: 'cruise', cruise: 10 });
      v.blink = 0;
      S.phase = 'leave'; S.T = 0;
      return;
    }
    if (S.phase === 'leave') {
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (v.removed || d > 140 || (S.T > 60 && !g.traffic.inView(v, d))) this.dispose(S);
    }
  }

  // Behind the van, on the pavement side if there is room.
  backOf(v) {
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    return { x: v.x - fx * (v.halfL + 0.9), z: v.z - fz * (v.halfL + 0.9) };
  }

  // The second guard at the back door, looking up and down the street.
  watch(G, at, dt) {
    if (G.dead || G.rag) return;
    if (dist(G.x, G.z, at.x, at.z) > 0.6) { walkTo(G, at.x, at.z, dt, 0.5); return; }
    G.speed = 0; G.anim = 'guard';
    G.lookT = (G.lookT || 0) - dt;
    if (G.lookT <= 0) { G.lookT = rand.range(2, 4); G.lookH = rand.range(-Math.PI, Math.PI); }
    G.heading = G.vh = dampAngle(G.heading, G.lookH ?? G.heading, 2, dt);
  }

  out(S) {
    const g = this.game, v = S.v;
    let side = 1;
    for (const p of [S.carrier, S.guard]) {
      const q = v.doorPoint(side); side = -side;
      p.inVehicle = null;
      if (!g.grid.blocked(q.x, q.z)) { p.x = q.x; p.z = q.z; }
      p.heading = p.vh = v.heading;
      p.state = 'wander'; p.brain = guardBrain; p.anim = 'idle';
    }
    v.crew = []; v.driver = null; v.ai = null;
    v.vx = v.vz = 0;
    this.caseOn(S, true);
    S.phase = 'toAtm'; S.T = 0;
  }

  // The case in the carrier's hand (a dark bag in the left hand).
  caseOn(S, on) {
    const C = S.carrier;
    if (!S.bag) S.bag = C.h.addCarry('handL', 0x2b2e33);
    if (S.bag) S.bag.mesh.visible = on && S.hasCase;
  }

  dropCase(S) {
    const g = this.game, C = S.carrier;
    S.hasCase = false;
    if (S.bag) S.bag.mesh.visible = false;
    g.pickups.dropCash(C.x, C.z, S.cash, null, 0.4);
    if (S.phase !== 'fight') this.fight(S);
  }

  alarmed(S) {
    const g = this.game, pl = g.player, C = S.carrier, G = S.guard;
    for (const p of [C, G]) {
      if (p.dead || p.rag || p.fly || p.hurtBy || p.health < (p.h0 ?? p.health) - 2) return true;
    }
    const near = Math.min(dist(pl.x, pl.z, C.x, C.z), dist(pl.x, pl.z, G.x, G.z));
    // A gun out and pointed at one of them.
    const t = pl.aimTarget;
    if (t && t.kind === 'ped' && (t.target === C || t.target === G) && pl.weapon !== 'fists') return true;
    if (g.input.aiming() && pl.weapon !== 'fists' && !pl.vehicle && near < 10) return true;
    // Shots near.
    if (g.weapons.lastShotT > g.time - 0.2 && near < 40) return true;
    return false;
  }

  fight(S) {
    const g = this.game, pl = g.player;
    S.phase = 'fight'; S.T = 0;
    if (S.v.ai) S.v.ai = null;
    for (const p of [S.carrier, S.guard]) {
      if (p.dead || p.removed || p.inVehicle) continue;
      p.brain = guardBrain; p.fightOn = true;
      p.h.gun.visible = true; p.h.setGun('pistol'); p.gunSound = 'pistol';
      if (g.speech) g.speech.say(p, 'guardAlarm', { force: true });
    }
    g.police.crime(2, pl.x, pl.z, 'robbery');
    if (g.police.wanted < 2) g.police.setWanted(2);
  }

  // Off our hands: the survivors stay put on guard a while, then the
  // ordinary people logic; the van left where it stands.
  release(S) {
    for (const p of [S.carrier, S.guard]) {
      if (p.removed || p.dead) continue;
      p.fightOn = false; p.brain = null; p.persistent = false;
      if (!p.inVehicle) { p.state = 'wander'; }
    }
    if (!S.v.removed) S.v.rescue = false;
    this.s = null;
  }

  dispose(S) {
    const g = this.game, v = S.v;
    for (const p of [S.carrier, S.guard]) { if (p.removed) continue; if (p.inVehicle === v || !p.dead) { p.inVehicle = null; p.remove(); } }
    if (!v.removed) g.removeVehicle(v);
    this.s = null;
  }

  // A charge on the back doors (systems/charges.js): they burst open, the
  // cash bags of the round tumble out behind, the crew comes out shooting.
  blownOpen(S) {
    const g = this.game, v = S.v;
    if (S.blown || v.removed) return;
    S.blown = true;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const bx = v.x - fx * (v.halfL + 0.2), bz = v.z - fz * (v.halfL + 0.2);
    // (an armoured van does not catch fire from its own doors)
    if (!v.dead) { v.burnTimer = 0; v.health = Math.max(v.health, v.maxHealth * 0.35); }
    v.dent(bx, bz, 18, true);
    // The two leaves, torn off.
    if (g.effects.initDebris && !g.effects.frag) g.effects.initDebris();
    if (g.effects.carDebris) for (const s of [-1, 1]) g.effects.carDebris(v, bx + rx * 0.5 * s, 1.2, bz + rz * 0.5 * s, -fx * 4 + rx * 2 * s, -fz * 4 + rz * 2 * s, 18, true, 0);
    g.effects.sparks(new THREE.Vector3(bx, 1.3, bz), 0xffc46b, 14, 2.5, 1.2);
    // The bags: the round's takings, a few thousand euros each.
    const n = 3 + (rand() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const s = (i - (n - 1) / 2) * 0.8 + rand.range(-0.2, 0.2), out = rand.range(1.2, 3.2);
      const x = bx - fx * out + rx * s, z = bz - fz * out + rz * s;
      if (g.grid.blocked(x, z)) continue;
      g.pickups.dropCash(x, z, Math.round(rand.range(2500, 6000) / 50) * 50, null, 0.4);
    }
    g.stats.vanBlown = (g.stats.vanBlown || 0) + 1;
    g.hud.toast('Les portes du fourgon ont sauté : les sacs sont sur la chaussée. Vite !');
    // The crew in the cab comes out shooting.
    for (const p of [S.carrier, S.guard]) {
      if (p.dead || p.removed || p.inVehicle !== v) continue;
      const q = v.doorPoint(p === S.carrier ? 1 : -1);
      p.inVehicle = null;
      if (!g.grid.blocked(q.x, q.z)) { p.x = q.x; p.z = q.z; }
      p.heading = p.vh = v.heading;
      p.state = 'wander';
    }
    v.crew = []; v.driver = null; v.ai = null;
    if (S.phase !== 'fight') this.fight(S);
    if (g.police.wanted < 3) g.police.setWanted(3, v.x, v.z);
  }

  scare(x, z) {
    const S = this.s;
    if (S && S.phase !== 'drive' && S.phase !== 'leave' && S.phase !== 'fight' && dist(S.carrier.x, S.carrier.z, x, z) < 40) this.fight(S);
  }
}
