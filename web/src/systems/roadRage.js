// Drivers who leave their car: the one the player just rammed storms out
// to have it out with him (or bangs on his window), the one whose car lies
// on its roof or is about to burn climbs out and runs.

import * as THREE from 'three';
import { rand, dist, dampAngle } from '../util.js';
import { Driver } from './traffic.js';

// The driver gets out by the door; the car is left where it stands.
export function leaveCar(g, v, mood, from) {
  const d = v.driver;
  if (!d || d === 'player' || d.dead || d.inVehicle !== v) return null;
  d.inVehicle = null;
  let out = 1;
  for (const side of [1, -1]) {
    const p = v.doorPoint(side);
    if (!g.grid.blocked(p.x, p.z)) { d.x = p.x; d.z = p.z; out = side; break; }
  }
  // Running away, people leave the door wide open; otherwise they shut it.
  // (a car on its side or its roof: out through the window, the glass
  // kicked out, as the player does: systems/windowEscape.js)
  if (v.doors && v.dyn && v.upY < 0.55) { const dr = v.door(out, true); if (dr && dr.glass && !dr.glassGone) { v.smashWindow(dr, true); g.audio.glass(d.x, d.z); } }
  else if (v.doors) { if (mood === 'calm' || mood === 'argue') v.openDoor(out, true, 1.1); else v.flingDoor(out, true, 3.5); }
  d.heading = d.vh = v.heading;
  v.driver = null;
  v.ai = null;
  v.blink = 0;
  v.brakeLight = 0;
  if (mood === 'calm') {
    d.brain = null; d.state = 'wander';
  } else if (mood === 'rage') {
    d.brain = rageBrain;
    d.rageT = 0; d.rageCd = 0.6;
    g.speech.say(d, 'rage', { force: true, cd: 3 });
  } else {
    d.brain = null;
    d.state = 'flee';
    d.threat = from || { x: v.x, z: v.z };
    d.timer = 8;
    g.speech.say(d, 'panic', { cd: 3 });
  }
  return d;
}

function calmDown(p, flee) {
  const g = p.game, pl = g.player;
  p.brain = null;
  p.fighting = false; p.swingT = 0; p.blockT = 0;
  if (p.knife) { p.knife = false; p.h.gun.visible = false; }
  p.anim = 'walk';
  if (flee) {
    p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 10;
    g.speech.say(p, 'aimed', { force: true, cd: 3 });
  } else {
    p.state = 'wander';
  }
}

// Storms at the player: punches him on foot, bangs on the window when he
// sits in a stopped car; gives up when he drives off, draws a gun on him,
// or after half a minute; runs when badly hurt.
export function rageBrain(p, dt) {
  const g = p.game, pl = g.player;
  p.rageT += dt;
  p.anim = 'idle'; p.speed = 0;
  const car = pl.vehicle;
  const goal = car ? car.doorPoint(1) : pl;
  const d = dist(p.x, p.z, goal.x, goal.z);
  const armed = !car && g.input.aiming() && !pl.guard && dist(p.x, p.z, pl.x, pl.z) < 25;
  if (pl.dead || armed || p.health < 25 || (car && car.speed > 7) || p.rageT > 30 || d > 45) {
    calmDown(p, armed || p.health < 25);
    return;
  }
  const face = Math.atan2((car ? car.x : pl.x) - p.x, (car ? car.z : pl.z) - p.z);
  const reach = car ? 0.9 : p.knife ? 1.25 : 1.15;
  p.rageCd -= dt;
  p.fighting = !car;
  // Hurt, a bold man may pull a knife (once): the fight turns ugly.
  if (!car && !p.knifeCheck && p.health < 45 && p.bold && !(p.outfit && p.outfit.female)) {
    p.knifeCheck = true;
    if (rand() < 0.3) {
      p.knife = true;
      p.h.setGun('knife'); p.h.gun.visible = true;
      p.rageCd = Math.max(p.rageCd, 0.6);
      g.speech.say(p, 'knifeOut', { cd: 3, force: true });
    }
  }
  // A swing under way: it lands at full stretch, if he is still there.
  if (p.swingT > 0) {
    p.swingT -= dt;
    p.anim = p.knife ? 'stab' : 'punch';
    p.heading = dampAngle(p.heading, face, 6, dt);
    if (p.swingT <= 0) land(p, g, pl, car, reach);
    return;
  }
  if (p.blockT > 0) { p.blockT -= dt; p.anim = 'guard'; p.heading = dampAngle(p.heading, face, 12, dt); return; }
  if (d > reach) {
    const run = d > 3.5;
    p.speed = run ? 4.4 : 1.9;
    p.anim = run ? 'run' : 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(goal.x - p.x, goal.z - p.z), true, 2), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    if (rand() < dt * 0.25) g.speech.say(p, 'rage', { cd: 4 });
    return;
  }
  p.heading = dampAngle(p.heading, face, 12, dt);
  // Squared up between blows: fists up (or the blade out), shifting.
  p.anim = car ? 'idle' : 'guard';
  if (p.rageCd > 0) return;
  // The blow: the arm goes out over a third of a second and lands at full
  // stretch (stepping back out of reach makes it miss).
  p.punchT = 0.3;
  p.swingT = 0.15;
  p.anim = p.knife ? 'stab' : 'punch';
  p.swungAt = true; // (hitting back is self-defence now)
}

function land(p, g, pl, car, reach) {
  if (car) {
    // Fists on the glass.
    g.audio.punch();
    p.rageCd = rand.range(0.7, 1.1);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.05);
    if (rand() < 0.3) g.speech.say(p, 'rage', { cd: 3 });
    return;
  }
  p.rageCd = p.knife ? rand.range(1.0, 1.5) : rand.range(0.8, 1.2);
  const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz) || 1;
  const front = (dx * Math.sin(p.heading) + dz * Math.cos(p.heading)) / d;
  if (d > reach + 0.45 || front < 0.4 || pl.vehicle || pl.dead) {
    // Into thin air.
    g.audio.noiseBurst && g.audio.noiseBurst(0.12, 700, 0.12);
    return;
  }
  g.audio.punch();
  if (p.knife) {
    if (pl.takeBlow(16, p)) {
      g.effects.blood(new THREE.Vector3(pl.x - dx / d * 0.15, 1.15, pl.z - dz / d * 0.15));
      g.cam.shake = Math.max(g.cam.shake || 0, 0.2);
    }
  } else if (pl.takeBlow(7, p)) g.cam.shake = Math.max(g.cam.shake || 0, 0.15);
  if (!g.interior) g.peds.spectate((p.x + pl.x) / 2, (p.z + pl.z) / 2, 24, 4, 3, true);
}

// A passer-by who owns a parked car: walks to its door, gets in, and after
// a moment (seat belt, mirror) pulls out into the traffic.
export function ownerBrain(p, dt) {
  const g = p.game, v = p.ownCar;
  p.ownT = (p.ownT || 0) + dt;
  const gone = !v || v.removed || v.dead || v.driver || !v.parked || v === g.player.lastVehicle && g.player.vehicle === v;
  if (gone || p.state !== 'wander' || p.ownT > 40) { p.brain = null; p.ownCar = null; p.anim = 'walk'; return; }
  const door = v.doorPoint(1);
  const d = dist(p.x, p.z, door.x, door.z);
  if (d > 0.6 && !(d < 2 && p.ownT > 20)) {
    p.speed = 1.6; p.anim = 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(door.x - p.x, door.z - p.z), true, 1.5), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    return;
  }
  // In.
  p.brain = null; p.ownCar = null;
  p.inVehicle = v; v.driver = p;
  if (v.doors) v.openDoor(1, true, 0.5);
  v.parked = false;
  v.ai = new Driver(v, { mode: 'stop' });
  v.ai.departT = rand.range(1.2, 2.5);
  g.audio.door && dist(v.x, v.z, g.player.x, g.player.z) < 25 && g.audio.door();
  p.sync();
}

// A van double-parked with its hazards on: the driver takes a parcel from
// the back to a door on the pavement, waits there a moment (a signature),
// walks back and drives off. Trouble, or the van gone, ends the round.
export function courierBrain(p, dt) {
  const g = p.game, c = p.courier, v = c.car, pl = g.player;
  c.t += dt;
  const threat = (g.input.aiming() && !pl.vehicle && dist(p.x, p.z, pl.x, pl.z) < 25) || p.hurtBy || p.health < 60;
  if (threat || v.removed || v.dead || (v.driver && v.driver !== p) || c.t > 90) {
    p.courier = null; p.h.setParcel(false);
    if (!v.removed && !v.driver) { v.blink = 0; v.delivery = null; }
    calmDown(p, threat);
    return;
  }
  const go = (tx, tz, carry) => {
    const d = dist(p.x, p.z, tx, tz);
    if (d < 0.6) return true;
    p.speed = 1.45; p.anim = carry ? 'carry' : 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(tx - p.x, tz - p.z), true, 1.5), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    if (c.t > 40 && d < 2.5) return true;
    return false;
  };
  if (c.phase === 'back') {
    // To the back doors for the parcel.
    const bx = v.x - Math.sin(v.heading) * (v.halfL + 0.7), bz = v.z - Math.cos(v.heading) * (v.halfL + 0.7);
    if (go(bx, bz, false)) { c.phase = 'load'; c.w = rand.range(1.2, 2.2); }
    return;
  }
  if (c.phase === 'load') {
    p.speed = 0; p.anim = 'idle';
    p.heading = dampAngle(p.heading, v.heading, 6, dt);
    if ((c.w -= dt) <= 0) { c.phase = 'out'; p.h.setParcel(true); }
    return;
  }
  if (c.phase === 'out') {
    if (go(c.door.x + c.door.nx * 0.7, c.door.z + c.door.nz * 0.7, true)) { c.phase = 'wait'; c.w = rand.range(5, 10); }
    return;
  }
  if (c.phase === 'wait') {
    // At the door: the parcel handed over, a signature on the scanner.
    p.speed = 0;
    p.heading = dampAngle(p.heading, Math.atan2(-c.door.nx, -c.door.nz), 6, dt);
    c.w -= dt;
    p.anim = c.w > 2.5 ? 'carry' : 'phone';
    if (c.w < 2.5) p.h.setParcel(false);
    if (c.w <= 0) c.phase = 'return';
    return;
  }
  // Back in, and off.
  const door = v.doorPoint(1);
  if (!go(door.x, door.z, false)) return;
  p.brain = null; p.courier = null;
  p.inVehicle = v; v.driver = p; v.delivery = null;
  if (v.doors) v.openDoor(1, true, 0.5);
  v.parked = false;
  v.ai = new Driver(v, { mode: 'stop' });
  v.ai.departT = rand.range(1.2, 2.2);
  v.ai.reacted = true;
  v.blink = 1; // (indicator out into the traffic)
  p.sync();
}

// Two drivers after a fender-bender: out of their cars, they meet between
// them, argue (one photographs the damage for the « constat »), then go
// back, get in and drive off. A gun, a blow or a stolen car ends it.
export function argueBrain(p, dt) {
  const g = p.game, a = p.argue, pl = g.player;
  a.t += dt;
  const car = a.car;
  const threat = (g.input.aiming() && !pl.vehicle && dist(p.x, p.z, pl.x, pl.z) < 25) || p.hurtBy || p.health < 60;
  if (threat || car.removed || car.dead || (car.driver && car.driver !== p) || a.t > 70) {
    p.argue = null;
    calmDown(p, true);
    return;
  }
  if (a.t < a.dur) {
    const d = dist(p.x, p.z, a.spot.x, a.spot.z);
    if (d > 0.5 && a.t < 9) {
      p.speed = 1.5; p.anim = 'walk';
      p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(a.spot.x - p.x, a.spot.z - p.z), true, 1.5), 8, dt);
      if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
      return;
    }
    p.speed = 0;
    const o = a.other && !a.other.removed && !a.other.dead && a.other.argue ? a.other : a.otherCar;
    p.heading = dampAngle(p.heading, Math.atan2(o.x - p.x, o.z - p.z), 6, dt);
    p.anim = a.photo && a.t > a.dur * 0.55 ? 'photo' : 'talk';
    if ((a.sayT -= dt) <= 0) { a.sayT = rand.range(2.5, 4.5); g.speech.say(p, 'argue', { cd: 2 }); }
    return;
  }
  // Back to the car, and off.
  const door = car.doorPoint(1);
  const d = dist(p.x, p.z, door.x, door.z);
  if (d > 0.6 && a.t < a.dur + 15) {
    p.speed = 1.6; p.anim = 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(door.x - p.x, door.z - p.z), true, 1.5), 8, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    return;
  }
  p.brain = null; p.argue = null;
  p.inVehicle = car; car.driver = p;
  if (car.doors) car.openDoor(1, true, 0.5);
  car.parked = false;
  car.ai = new Driver(car, { mode: 'stop' });
  car.ai.departT = rand.range(1.5, 3);
  car.ai.reacted = true;
  p.sync();
}

