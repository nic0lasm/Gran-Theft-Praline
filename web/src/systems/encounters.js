// Street encounters: now and then, not far from the player, a thief
// snatches a passer-by's bag and runs. Catch him (a punch, a tackle at a
// sprint, a car) and he drops it; bring the bag back to its owner for a
// reward, or keep what is inside. Ignore it and he gets away.
// Or a car thief: he walks up to a parked car, looks round, elbows the
// side window in (the alarm wails), gets in and drives off; its owner
// runs out shouting. Stop him (drag him out, wreck his getaway) and drive
// the car back to its owner for a reward, or keep it.

import { dist, rand, dampAngle } from '../util.js';
import { Driver } from './traffic.js';
import { ownerBrain } from './roadRage.js';
import { randomOutfit } from '../entities/humanoid.js';

// The car thief on foot: to the driver's door, a look round, the window.
function carThiefBrain(p, dt) {
  const g = p.game, ev = p.ev;
  if (!ev || ev.thief !== p) { p.brain = null; return; }
  const v = ev.car;
  if (v.removed || v.dead || v.driver) { g.encounters.end(); return; }
  ev.t += dt;
  const door = v.doorPoint(1);
  if (ev.phase === 'approach') {
    const d = dist(p.x, p.z, door.x, door.z);
    if (d > 0.55 && ev.t < 35) {
      p.speed = d > 6 ? 1.75 : 1.4; p.anim = 'walk';
      p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(door.x - p.x, door.z - p.z), true, 1.5), 8, dt);
      if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
      return;
    }
    ev.phase = 'look'; ev.t = 0;
  }
  p.speed = 0;
  const face = Math.atan2(v.x - p.x, v.z - p.z);
  if (ev.phase === 'look') {
    // (over one shoulder, then the other)
    p.anim = 'idle';
    p.heading = dampAngle(p.heading, face + Math.sin(ev.t * 2.2) * 1.2, 5, dt);
    if (ev.t > 2.4) { ev.phase = 'smash'; ev.t = 0; }
    return;
  }
  if (ev.phase === 'smash') {
    p.anim = 'punch';
    p.heading = dampAngle(p.heading, face, 12, dt);
    if (ev.t > 0.3 && !ev.broke) g.encounters.breakIn();
    if (ev.t > 0.9) { ev.phase = 'open'; ev.t = 0; v.openDoor(1, true, 1.4); if (dist(v.x, v.z, g.player.x, g.player.z) < 30) g.audio.door(); }
    return;
  }
  if (ev.phase === 'open') {
    p.anim = 'idle';
    p.heading = dampAngle(p.heading, v.heading, 8, dt);
    if (ev.t > 0.7) g.encounters.thiefIn();
  }
}

// The owner: out after the thief, shouting, then on the phone where the
// car was, waiting.
function carOwnerBrain(p, dt) {
  const g = p.game, ev = p.ev;
  if (!ev || ev.owner !== p) { p.brain = null; return; }
  const v = ev.car;
  const tx = ev.spot.x, tz = ev.spot.z;
  const d = dist(p.x, p.z, tx, tz);
  if (d > 2.5 && !ev.waiting) {
    p.speed = 3.6; p.anim = 'run';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(tx - p.x, tz - p.z), true, 1.5), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    return;
  }
  ev.waiting = true;
  p.speed = 0;
  // (watching the car go, then a call; the car back: waiting by it)
  const look = !v.removed ? Math.atan2(v.x - p.x, v.z - p.z) : p.heading;
  p.heading = dampAngle(p.heading, look, 4, dt);
  p.anim = ev.phase === 'drive' && dist(v.x, v.z, p.x, p.z) > 25 ? 'phone' : 'idle';
}

function thiefBrain(p, dt) {
  const g = p.game, ev = p.ev, pl = g.player;
  if (!ev || ev.thief !== p) { p.brain = null; return; }
  p.anim = 'walk';
  const v = ev.victim;
  if (ev.phase === 'approach') {
    if (!v || v.removed || v.dead || v.inVehicle) { g.encounters.end(); return; }
    const d = dist(p.x, p.z, v.x, v.z);
    p.speed = d > 4 ? 2.4 : 1.8;
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(v.x - p.x, v.z - p.z), true, 1.5), 8, dt);
    p.move(dt, true);
    if (d < 1.1 || (ev.t += dt) > 25) g.encounters.snatch();
    return;
  }
  // Running off with it, away from the player.
  const dp = dist(p.x, p.z, pl.x, pl.z);
  // A sprinting player running into him: tackled.
  if (dp < 0.9 && !pl.vehicle && pl.speed > 5 && !p.fly && !p.rag) {
    const l = dp || 1;
    p.fly = { vx: (p.x - pl.x) / l * 3.5 + pl.vx * 0.5, vz: (p.z - pl.z) / l * 3.5 + pl.vz * 0.5, vy: 0.4, spin: 2 };
    g.audio.punch();
  }
  ev.runT += dt;
  p.speed = ev.runT < 25 ? 5.6 : 4.6; // (he tires)
  p.anim = 'run';
  const away = Math.atan2(p.x - pl.x, p.z - pl.z);
  p.heading = dampAngle(p.heading, p.steerFree(away, true, 2.5), 6, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1.2, true);
}

export class Encounters {
  constructor(game) {
    this.game = game;
    this.t = rand.range(50, 100);
    this.ev = null;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (!this.ev) {
      if ((this.t -= dt) > 0) return;
      this.t = rand.range(90, 180);
      if (g.interior || g.police.wanted > 0 || (g.missions && g.missions.active) || pl.dead || (pl.vehicle && pl.vehicle.speed > 8)) return;
      if (rand() < 0.5 && this.startCar()) return;
      this.start();
      return;
    }
    const ev = this.ev, th = ev.thief, v = ev.victim;
    ev.age += dt;
    if (ev.kind === 'car') { this.carUpdate(ev, dt); return; }
    if (ev.phase === 'run') {
      // Down (punched, tackled, run over, shot): the bag falls.
      if (!ev.bag && (th.dead || th.rag || th.fly || th.stunT > 0 || th.health < ev.hp0)) this.drop();
      else if (!ev.bag && dist(th.x, th.z, pl.x, pl.z) > 110) {
        g.hud.toast('Le voleur s’est échappé.');
        this.end();
        return;
      }
    }
    if (ev.carrying) {
      if (v && !v.removed && !v.dead && dist(v.x, v.z, pl.x, pl.z) < 2.4 && !pl.vehicle) {
        g.addMoney(ev.reward); g.audio.cash();
        if (g.speech) g.speech.say(v, 'thanks', { force: true });
        g.hud.toast(`Sac rendu : ${ev.reward} € de récompense.`);
        g.stats.goodDeeds = (g.stats.goodDeeds || 0) + 1;
        this.end();
      } else if (!v || v.removed || v.dead || dist(v.x, v.z, pl.x, pl.z) > 150 || ev.age > ev.keepAt) {
        g.addMoney(ev.cash); g.audio.cash();
        g.hud.toast(`Vous gardez le contenu du sac : ${ev.cash} €.`);
        this.end();
      } else if (!g.hud.helpLocked) g.hud.help('Rapportez le sac à sa propriétaire (point vert sur la carte), ou gardez-le');
    } else if (ev.bag && !ev.bag.active && !ev.carrying) {
      // (the bag lay there too long)
      this.end();
    }
    if (ev.age > 240) this.end();
  }

  start() {
    const g = this.game, pl = g.player;
    const c = [];
    for (const p of g.peds.list) {
      if (p.dead || p.cop || p.persistent || p.brain || p.inVehicle || p.jogger || p.rag || p.state !== 'wander') continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d > 18 && d < 50 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) c.push(p);
    }
    if (!c.length) return;
    const v = rand.pick(c);
    // The thief comes up from behind her.
    const bh = (v.vh ?? v.heading) + Math.PI;
    let x = v.x + Math.sin(bh) * 7, z = v.z + Math.cos(bh) * 7;
    if (g.grid.blocked(x, z)) {
      const f = g.grid.findNearest(x, z, (t) => t === 0, 5);
      if (!f) return;
      x = f.x; z = f.z;
    }
    const P = v.constructor;
    const th = new P(g, x, z);
    th.heading = th.vh = Math.atan2(v.x - x, v.z - z);
    th.persistent = true; th.criminal = true; th.brain = thiefBrain;
    g.peds.list.push(th);
    this.ev = th.ev = { thief: th, victim: v, phase: 'approach', t: 0, age: 0, runT: 0, bag: null, carrying: false, hp0: th.health, reward: rand.int(60, 150), cash: rand.int(40, 120), keepAt: 0 };
  }

  // A parked car in the player's sight and a thief coming for it.
  startCar() {
    const g = this.game, pl = g.player, grid = g.grid;
    const cars = [];
    for (const v of g.vehicles) {
      if (!v.parked || v.dead || v.driver || v.isBoat || v.def.bike || v.def.bus || v.def.armored || v.def.tow || v.def.police || v.def.ambulance || v.def.fire) continue;
      if (v.mission || v.export || v.playerOwned || v === pl.lastVehicle || v.towBy || (v.alarmT > 0) || (v.upY !== undefined && v.upY < 0.9)) continue;
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (d < 18 || d > 55 || !grid.lineOfSight(pl.x, pl.z, v.x, v.z)) continue;
      const door = v.doorPoint(1);
      if (grid.blocked(door.x, door.z)) continue;
      cars.push(v);
    }
    if (!cars.length) return false;
    const v = rand.pick(cars);
    // He comes along the pavement from the far side, 9-14 m off.
    let x = null, z = null;
    for (let k = 0; k < 12 && x === null; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(9, 14);
      const cx = v.x + Math.sin(a) * r, cz = v.z + Math.cos(a) * r;
      if (grid.blocked(cx, cz) || grid.type(cx, cz) === 1) continue;
      if (dist(cx, cz, pl.x, pl.z) < dist(v.x, v.z, pl.x, pl.z)) continue;
      x = cx; z = cz;
    }
    if (x === null) return false;
    const P = g.peds.list.length ? g.peds.list[0].constructor : null;
    if (!P) return false;
    const base = randomOutfit();
    const th = new P(g, x, z, { outfit: { ...base, female: false, hairStyle: 'short', lipstick: null, handbag: null, shopping: null, hat: null, legs: 'pants', sleeves: 'long', hood: true, jacket: null, top: rand.pick([0x1d1f24, 0x2b2f38, 0x3a3f46]), bottom: rand.pick([0x22252c, 0x34383f]) } });
    th.heading = th.vh = Math.atan2(v.x - x, v.z - z);
    th.persistent = true; th.criminal = true; th.brain = carThiefBrain;
    g.peds.list.push(th);
    this.ev = th.ev = { kind: 'car', thief: th, car: v, phase: 'approach', t: 0, age: 0, owner: null, spot: { x: v.x, z: v.z }, reward: rand.int(120, 260), broke: false, stopT: 0, hp0: th.health };
    return true;
  }

  // The window goes in: the alarm, heads turning, the owner running out.
  breakIn() {
    const g = this.game, ev = this.ev, v = ev.car, th = ev.thief, pl = g.player;
    ev.broke = true;
    if (!v.smashWindow(v.door(1, true)) || !v.doors.length) g.audio.glass();
    v.doorLock = false; v.locked = false;
    g.startAlarm(v, 1, 14);
    g.peds.spectate(v.x, v.z, 30, 2, 5);
    // The owner: a passer-by near the car (or someone out of a door).
    let best = null, bd = 30;
    for (const p of g.peds.list) {
      if (p === th || p.dead || p.cop || p.persistent || p.brain || p.inVehicle || p.rag || p.bench || p.partner || p.state !== 'wander') continue;
      const d = dist(p.x, p.z, v.x, v.z);
      if (d > 8 && d < bd) { bd = d; best = p; }
    }
    if (best) {
      best.releaseActivity && best.releaseActivity();
      best.persistent = true; best.brain = carOwnerBrain; best.ev = ev;
      ev.owner = best;
      if (g.speech) g.speech.say(best, 'carOwner', { force: true });
    }
    if (dist(v.x, v.z, pl.x, pl.z) < 70) g.hud.toast('Vol de voiture ! Arrêtez le voleur (point rouge sur la carte).');
  }

  thiefIn() {
    const g = this.game, ev = this.ev, v = ev.car, th = ev.thief;
    th.brain = null;
    th.inVehicle = v; v.driver = th;
    v.parked = false;
    v.ai = new Driver(v, { mode: 'panic', cruise: 11 });
    th.sync();
    ev.phase = 'drive'; ev.t = 0;
    // (half the time someone has called the police: a car comes after him)
    ev.copT = rand() < 0.5 ? rand.range(6, 12) : -1;
  }

  carUpdate(ev, dt) {
    const g = this.game, pl = g.player, th = ev.thief, v = ev.car, o = ev.owner;
    ev.t += dt;
    if (ev.phase === 'approach' || ev.phase === 'look' || ev.phase === 'smash' || ev.phase === 'open') {
      // (scared off: hurt, or the player's gun on him)
      if (th.dead || th.rag || th.fly || th.health < ev.hp0 - 5 || (th.state === 'hands')) { this.end(); return; }
      if (ev.age > 70) this.end();
      return;
    }
    if (ev.phase === 'drive') {
      if (v.removed) { this.end(); return; }
      if (v.dead) { g.hud.toast('La voiture volée est détruite.'); this.end(); return; }
      // Out of the car (dragged out, fled the wreck) or dead at the wheel.
      const out = th.dead || th.removed || th.inVehicle !== v;
      // (a car that has stopped for good, the player close: he bolts)
      const chased = g.trafficStop && g.trafficStop.s && g.trafficStop.s.car === v;
      if (!out && !chased && v.speed < 0.6 && dist(v.x, v.z, pl.x, pl.z) < 12) ev.stopT += dt; else ev.stopT = 0;
      if (!out && ev.stopT > 3 && v.driver === th) {
        v.driver = null; th.inVehicle = null;
        const dp = v.doorPoint(1);
        if (!g.grid.blocked(dp.x, dp.z)) { th.x = dp.x; th.z = dp.z; }
        v.openDoor(1, true, 0.8); v.ai = null;
        th.state = 'flee'; th.threat = { x: pl.x, z: pl.z }; th.timer = 12;
        th.sync();
      }
      if (ev.copT > 0 && (ev.copT -= dt) <= 0 && g.police.wanted === 0 && !out && g.trafficStop) g.trafficStop.chase(v);
      if (out && g.trafficStop && g.trafficStop.s && g.trafficStop.s.car === v) {
        // (the police have him: the car stays with them)
        this.end();
        return;
      }
      if (out || ev.stopT > 3) {
        th.persistent = false; th.criminal = true;
        if (!th.dead && !th.removed && g.speech) g.speech.say(th, 'caught', { force: true });
        if (v.ai && v.driver !== 'player') v.ai = null;
        ev.phase = 'back'; ev.t = 0;
        if (o && !o.dead && !o.removed) g.hud.toast('Voiture récupérée ! Rendez-la à son propriétaire (point vert), ou gardez-la.');
        else { g.hud.toast('Voiture récupérée.'); this.end(); }
        return;
      }
      if (dist(v.x, v.z, pl.x, pl.z) > 160 || ev.age > 300) { g.hud.toast('Le voleur s’est échappé avec la voiture.'); this.end(); }
      return;
    }
    if (ev.phase === 'back') {
      if (!o || o.dead || o.removed || v.removed || v.dead || ev.t > 150) { this.end(); return; }
      if (dist(v.x, v.z, o.x, o.z) > 250) { this.end(); return; }
      // The car brought back to him (left within a few metres): thanks,
      // the reward, and he drives it away.
      if (dist(v.x, v.z, o.x, o.z) < 8 && !v.driver && v.speed < 0.5) {
        g.addMoney(ev.reward); g.audio.cash();
        if (g.speech) g.speech.say(o, 'carBack', { force: true });
        g.hud.toast(`Voiture rendue : ${ev.reward} € de récompense.`);
        g.stats.goodDeeds = (g.stats.goodDeeds || 0) + 1;
        v.parked = true; v.ai = null;
        if (pl.lastVehicle === v) pl.lastVehicle = null;
        o.brain = null; o.persistent = false; o.ev = null; o.state = 'wander';
        o.brain = ownerBrain; o.ownCar = v; o.ownT = 0;
        ev.owner = null;
        this.end();
      } else if (!g.hud.helpLocked && v.driver === 'player') g.hud.help('Ramenez la voiture à son propriétaire (point vert sur la carte), ou gardez-la');
    }
  }

  snatch() {
    const g = this.game, ev = this.ev, v = ev.victim, th = ev.thief;
    ev.phase = 'run';
    if (v && !v.removed && !v.dead) {
      v.releaseActivity && v.releaseActivity();
      v.state = 'idle'; v.robbed = true;
      v.heading = Math.atan2(th.x - v.x, th.z - v.z);
      if (g.speech) g.speech.say(v, 'snatched', { force: true });
      if (v.h && v.h.flinch) v.h.flinch(Math.sin(v.heading), Math.cos(v.heading), 0.6, 'chest', v.heading);
    }
    g.audio.tone(900, 0.25, 0.06, 'triangle', 0, -300);
    g.hud.toast('Vol à l’arraché ! Rattrapez le voleur (point rouge sur la carte).');
  }

  drop() {
    const g = this.game, ev = this.ev, th = ev.thief;
    ev.bag = g.pickups.spawn('bag', th.x, th.z, { ttl: 90 });
    if (g.speech && !th.dead) g.speech.say(th, 'caught', { force: true });
    // Without it he just runs.
    th.brain = null; th.persistent = false;
    if (!th.dead) { th.state = 'flee'; th.threat = { x: g.player.x, z: g.player.z }; th.timer = 12; }
  }

  // The bag picked up (pickups.js).
  gotBag() {
    const ev = this.ev;
    if (!ev) return;
    ev.carrying = true; ev.keepAt = ev.age + 90;
    this.game.hud.toast('Sac récupéré. Rapportez-le à sa propriétaire, ou gardez-le.');
  }

  end() {
    const ev = this.ev;
    if (!ev) return;
    if (ev.kind === 'car') {
      const th = ev.thief, o = ev.owner;
      if (th && !th.removed && !th.stopRunner) {
        if (th.brain === carThiefBrain) th.brain = null;
        th.persistent = false; th.ev = null;
        if (!th.dead && !th.inVehicle) { th.state = 'flee'; th.threat = { x: th.x + 1, z: th.z }; th.timer = 6; }
      }
      if (o && !o.removed) { if (o.brain === carOwnerBrain) o.brain = null; o.persistent = false; o.ev = null; if (!o.dead) o.state = 'wander'; }
      this.ev = null;
      return;
    }
    const th = ev.thief, v = ev.victim;
    if (th && th.brain === thiefBrain) { th.brain = null; th.persistent = false; if (!th.dead) { th.state = 'flee'; th.threat = { x: th.x, z: th.z }; th.timer = 5; } }
    if (th) th.ev = null;
    if (v && v.robbed && !v.dead && v.state === 'idle') { v.state = 'wander'; v.robbed = false; }
    if (ev.bag && ev.bag.active) this.game.pickups.remove(ev.bag);
    this.ev = null;
  }

  drawMinimap(dot, flash) {
    const ev = this.ev;
    if (!ev) return;
    if (ev.kind === 'car') {
      if (ev.phase === 'drive' && !ev.car.removed) dot(ev.car.x, ev.car.z, 4.5, flash ? '#ff3030' : '#ffffff', '#000');
      if (ev.phase === 'back' && ev.owner && !ev.owner.removed) dot(ev.owner.x, ev.owner.z, 4.5, '#3fd16a', '#000');
      return;
    }
    if (ev.phase === 'run' && !ev.bag && !ev.thief.dead) dot(ev.thief.x, ev.thief.z, 4, flash ? '#ff3030' : '#ffffff', '#000');
    if (ev.bag && ev.bag.active) dot(ev.bag.x, ev.bag.z, 4, '#ffd34d', '#000');
    if (ev.carrying && ev.victim && !ev.victim.removed) dot(ev.victim.x, ev.victim.z, 4.5, '#3fd16a', '#000');
  }
}
