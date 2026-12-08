// Drivers who leave their car: the one the player just rammed storms out
// to have it out with him (or bangs on his window), the one whose car lies
// on its roof or is about to burn climbs out and runs.

import { rand, dist, dampAngle } from '../util.js';

// The driver gets out by the door; the car is left where it stands.
export function leaveCar(g, v, mood, from) {
  const d = v.driver;
  if (!d || d === 'player' || d.dead || d.inVehicle !== v) return null;
  d.inVehicle = null;
  for (const side of [1, -1]) {
    const p = v.doorPoint(side);
    if (!g.grid.blocked(p.x, p.z)) { d.x = p.x; d.z = p.z; break; }
  }
  d.heading = d.vh = v.heading;
  v.driver = null;
  v.ai = null;
  v.brakeLight = 0;
  if (mood === 'rage') {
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
  const armed = !car && g.input.aiming() && dist(p.x, p.z, pl.x, pl.z) < 25;
  if (pl.dead || armed || p.health < 25 || (car && car.speed > 7) || p.rageT > 30 || d > 45) {
    calmDown(p, armed || p.health < 25);
    return;
  }
  const face = Math.atan2((car ? car.x : pl.x) - p.x, (car ? car.z : pl.z) - p.z);
  const reach = car ? 0.9 : 1.15;
  p.rageCd -= dt;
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
  if (p.rageCd > 0) return;
  p.punchT = 0.3;
  g.audio.punch();
  if (car) {
    // Fists on the glass.
    p.rageCd = rand.range(0.7, 1.1);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.05);
    if (rand() < 0.3) g.speech.say(p, 'rage', { cd: 3 });
  } else {
    p.rageCd = rand.range(0.8, 1.2);
    pl.hurt(7);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.15);
  }
}
