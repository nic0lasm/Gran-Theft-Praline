// Armed men brought down by gunfire, as in GTA: a cop, a mission gunman or
// a cash-in-transit guard badly hit goes over, and once the body has
// settled he stays down on his back, propped on an elbow. He drags himself
// away from the shooter on his heels, fires from the ground, presses the
// wound and calls out; a colleague may run in and haul him by the collar
// behind a car, firing one-handed. Aimed at from close, he lets go of the
// gun and holds up a hand. He bleeds out within a minute, or one more
// round finishes him.
//
// Ped fields: p.downed = { ph: 'fall' | 'in' | 'lie', t, bleed, gun, cd,
// crawl, moan, give, drag (the colleague pulling him), din (DownIn) }.
// Ped.damage calls goDown, Ped.updateRag hands the settled body to
// settle(), Ped.update runs update() while he lies there; police.copUpdate
// asks dragUpdate() first for every cop on foot.

import * as THREE from 'three';
import { makeRng, dist, clamp, dampAngle, wrapAngle } from '../util.js';
import { WEAPONS } from './weapons.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x0d0ed);
const J = ['hips', 'torso', 'head', 'armL', 'elbowL', 'armR', 'elbowR', 'legL', 'kneeL', 'legR', 'kneeR'];
const ease = (x) => x * x * (3 - 2 * x);
const _q = new THREE.Quaternion();

// Who goes down rather than on fighting or dead: the armed, badly hit by a
// bullet, out in the street.
export function canGoDown(p, g, kind, part) {
  if (kind !== 'bullet' || p.downed || p.dead || p.health <= 0 || p.ally || p.hostage || p.inVehicle || g.interior || p.removed) return false;
  const armed = p.cop ? g.police.cops.includes(p) : !!(p.brain && p.brain.armed);
  if (!armed) return false;
  if (p.health >= (p.cop ? 50 : 40)) return false;
  return rnd() < (part === 'legs' ? 0.85 : 0.6);
}

export function goDown(p, d) {
  const g = p.game;
  p.downed = {
    ph: 'fall', t: 0, bleed: rnd.range(38, 60), gun: !(p.disarmT > 0) && !!(p.cop || p.swat || p.gunSound || p.h.gun.visible),
    cd: rnd.range(1.2, 2.2), crawl: 0, crawlCd: rnd.range(0.5, 2), moan: rnd.range(1.5, 3), give: false, decided: false, aimedT: 0, drag: null, shots: 0,
  };
  p.cover = null; p.crouch = false; p.speed = 0; p.taserAim = 0; p.throwT = 0; p.flank = null;
  p.state = 'downed';
  // (a colleague he was hauling is dropped)
  if (p.dragging) { if (p.dragging.downed) { p.dragging.downed.drag = null; p.dragging.downed.helper = null; } p.dragging = null; }
  if (!p.rag && !p.fly) {
    const l = d ? Math.hypot(d.x, d.z) || 1 : 1;
    p.fly = { vx: d ? d.x / l * 1.5 : 0, vz: d ? d.z / l * 1.5 : 0, vy: 0.15, spin: 1.3 };
  }
  if (g.speech) g.speech.say(p, p.cop ? 'copHit' : 'downedHit', { force: true });
  if (p.cop) {
    g.police.radio(`Agent à terre, ${g.police.where(p.x, p.z)} ! Envoyez une ambulance !`, 14);
    // (the nearest colleague shouts it)
    let best = null, bd = 30;
    for (const c of g.police.cops) {
      if (c === p || c.dead || c.downed || c.inVehicle) continue;
      const dc = dist(c.x, c.z, p.x, p.z);
      if (dc < bd) { bd = dc; best = c; }
    }
    if (best && g.speech) g.speech.say(best, 'copDown', { cd: 3 });
  }
  if (g.stats) g.stats.downed = (g.stats.downed || 0) + 1;
  g.events.emit('pedDowned', p);
}

// From the pose the ragdoll left to lying on the back, propped up: the
// root moved to the pelvis and turned towards the feet, then body and
// joints eased into the 'downed' pose (a body face down rolls over).
export class DownIn {
  constructor(h, u) {
    this.h = h; this.t = 0; this.dur = u.faceUp ? 0.7 : 1.0;
    const dx = u.pelvis.x - u.head.x, dz = u.pelvis.z - u.head.z;
    this.heading = Math.atan2(dx, dz);
    this.x = u.pelvis.x; this.z = u.pelvis.z;
    const r = h.root, s = r.scale.x;
    const oldQ = r.quaternion.clone(), oldP = r.position.clone();
    r.rotation.order = 'YXZ';
    r.rotation.set(0, this.heading, 0);
    r.position.set(this.x, 0, this.z);
    const qi = r.quaternion.clone().invert();
    // (the body as it lies, in the new root's frame)
    const bq = qi.clone().multiply(oldQ).multiply(h.body.quaternion);
    const bp = oldP.clone().sub(r.position).applyQuaternion(qi).multiplyScalar(1 / s).add(h.body.position.clone().applyQuaternion(qi.clone().multiply(oldQ)));
    const from = J.map((j) => h[j].quaternion.clone()), hipsP = h.hips.position.clone();
    // The pose to reach: the rig run once through it.
    h.animate(0, 0, 'downed');
    this.to = { bq: h.body.quaternion.clone(), bp: h.body.position.clone(), q: J.map((j) => h[j].quaternion.clone()), hy: h.hips.position.y };
    this.from = { bq, bp, q: from, hy: hipsP.y };
    h.body.quaternion.copy(bq); h.body.position.copy(bp);
    J.forEach((j, i) => h[j].quaternion.copy(from[i]));
    h.hips.position.copy(hipsP);
    h.fall = 0;
  }

  update(dt) {
    this.t += dt;
    const k = ease(Math.min(1, this.t / this.dur)), h = this.h, A = this.from, B = this.to;
    h.body.quaternion.slerpQuaternions(A.bq, B.bq, k);
    h.body.position.lerpVectors(A.bp, B.bp, k);
    J.forEach((j, i) => h[j].quaternion.slerpQuaternions(A.q[i], B.q[i], k));
    h.hips.position.set(0, A.hy + (B.hy - A.hy) * k, 0);
    return this.t >= this.dur;
  }
}

// The fall is over (or has taken long enough): down for good.
export function settle(p) {
  const r = p.rag, D = p.downed;
  if (r.rag && r.read && r.toRig) { r.read(); r.toRig(); }
  const u = r.getUp();
  r.dispose();
  p.rag = null;
  D.din = new DownIn(p.h, u);
  p.x = D.din.x; p.z = D.din.z;
  p.heading = p.vh = D.din.heading;
  p.vs = 0; p.lean = null;
  D.ph = 'in';
}

function hostile(p, g) {
  if (p.cop) return g.police.wanted >= 2 && !g.player.cuffed && !g.player.surrender;
  return !!(p.brain && p.brain.armed && p.brain.armed(p));
}

// Back along the body (towards the head), if the ground there is free.
function slide(p, g, step) {
  const hx = Math.sin(p.heading), hz = Math.cos(p.heading);
  const nx = p.x - hx * step, nz = p.z - hz * step;
  // (the head end is a metre behind the hips)
  if (g.grid.blocked(nx, nz) || g.grid.blocked(nx - hx * 1.0, nz - hz * 1.0)) return false;
  p.x = nx; p.z = nz;
  return true;
}

export function update(p, dt) {
  const g = p.game, D = p.downed, h = p.h, pl = g.player;
  D.t += dt;
  if (D.ph === 'in') {
    const done = D.din.update(dt);
    h.animState = 'getup'; h.animSpeed = 0; h.animClock = (h.animClock || 0) + dt;
    h.touch();
    if (!done) return;
    D.ph = 'lie'; D.din = null;
    if (D.gun) { h.gun.visible = true; if (p.cop && !p.swat) h.setGun('pistol'); }
    // (the blood spreading under him)
    if (dist(p.x, p.z, pl.x, pl.z) < 60) g.effects.splat(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(0, 1, 0), rnd.range(0.6, 0.95), rnd.range(14, 22));
  }
  D.bleed -= dt * (D.drag ? 0.6 : 1);
  if (D.bleed <= 0) { p.die(null); return; }
  const d = dist(p.x, p.z, pl.x, pl.z);
  const on = hostile(p, g) && !pl.dead;
  const los = on && d < 45 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
  const face = Math.atan2(pl.x - p.x, pl.z - p.z);
  let anim = 'downed', speed = 0;
  // (whoever was coming for him, or pulling him, is gone or down himself)
  for (const k of ['drag', 'helper']) { const c = D[k]; if (c && (c.dead || c.removed || c.downed || c.rag || c.fly || c.dragging !== p)) D[k] = null; }
  if (D.drag) {
    // Hauled by a colleague (dragUpdate places him): the gun still up if he can.
    anim = los && D.gun && !D.give ? 'downedAim' : 'downedDrag';
    if (anim === 'downedAim' && Math.abs(wrapAngle(face - p.heading)) < 0.6) fire(p, g, d, dt, 0.5);
  } else if (D.give) {
    anim = 'downedGive';
    p.heading = dampAngle(p.heading, face, 0.8, dt);
  } else if (los && D.gun) {
    // A burst back on the heels now and then, the gun up between.
    if (D.crawl > 0) {
      D.crawl -= dt;
      anim = 'downedCrawl'; speed = 0.4;
      if (!slide(p, g, 0.38 * dt)) D.crawl = 0;
    } else {
      anim = 'downedAim';
      fire(p, g, d, dt, 1);
      if ((D.crawlCd -= dt) <= 0) {
        D.crawlCd = rnd.range(3.5, 7);
        if (d < 18) D.crawl = rnd.range(1.0, 2.2);
      }
    }
    p.heading = dampAngle(p.heading, face, 1.1, dt);
  } else {
    // Nobody to shoot at (or no gun): the hand on the wound; away from him
    // if he is close.
    if (on && d < 6 && D.crawl <= 0 && (D.crawlCd -= dt) <= 0) { D.crawlCd = rnd.range(3, 5); D.crawl = rnd.range(1.2, 2); }
    if (D.crawl > 0) { D.crawl -= dt; anim = 'downedCrawl'; speed = 0.4; if (!slide(p, g, 0.32 * dt)) D.crawl = 0; }
    if (d < 25) p.heading = dampAngle(p.heading, face, 0.5, dt);
  }
  if ((D.moan -= dt) <= 0) {
    D.moan = rnd.range(3.5, 6.5);
    if (d < 40 && g.speech) g.speech.say(p, D.give ? 'downedGive' : D.drag ? 'downedDragged' : 'downedMoan', { cd: 4 });
  }
  p.speed = speed; p.vs = speed; p.vh = p.heading; p.lean = null;
  h.animate(dt, speed, anim);
  p.sync();
}

// A shot from the ground: slower, wilder, low.
function fire(p, g, d, dt, k) {
  const D = p.downed;
  if ((D.cd -= dt) > 0) return;
  D.cd = rnd.range(0.9, 2.0) / k;
  D.shots++;
  const pl = g.player;
  const jo = g.partner && g.partner.drawFire(p, d);
  const tgt = jo || pl;
  const td = jo ? dist(p.x, p.z, jo.x, jo.z) : d;
  if (Math.abs(wrapAngle(Math.atan2(tgt.x - p.x, tgt.z - p.z) - p.heading)) > 0.7) return;
  g.weapons.npcShoot(p, tgt, (p.cop ? 0.17 : 0.13) * k * clamp(1.3 - td / 30, 0.25, 1.1) * (pl.vehicle && !jo ? 0.7 : 1));
}

// Let go of the gun, a hand up: done with fighting.
function give(p, g) {
  const D = p.downed, pl = g.player;
  D.give = true;
  if (p.h.gun.visible) {
    const wpn = p.swat ? 'rifle' : WEAPONS[p.gunSound] && !WEAPONS[p.gunSound].melee ? p.gunSound : 'pistol';
    const dx = pl.x - p.x, dz = pl.z - p.z, l = Math.hypot(dx, dz) || 1;
    g.pickups.dropCash(p.x + dx / l * 0.9, p.z + dz / l * 0.9, 0, wpn, 0, wpn === 'rifle' ? 30 : wpn === 'shotgun' ? 6 : 12);
    p.h.gun.visible = false;
  }
  D.gun = false;
  if (g.speech) g.speech.say(p, 'downedGive', { cd: 1, force: true });
  if (g.stats) g.stats.downedGive = (g.stats.downedGive || 0) + 1;
}

// Hauling a downed colleague to cover. Returns true while the cop is busy
// with it (copUpdate stops there).
export function dragUpdate(c, dt) {
  const g = c.game, pl = g.player, pol = g.police;
  let w = c.dragging;
  if (!w) {
    if (c.downed || pol.wanted < 2 || pl.vehicle || g.interior) return false;
    if ((c.dragLook = (c.dragLook || 0) - dt) > 0) return false;
    c.dragLook = 0.5;
    for (const o of pol.cops) {
      const D = o.downed;
      if (!D || D.ph !== 'lie' || D.drag || D.helper || D.dragTried || D.safe || o.dead || o.removed) continue;
      const dc = dist(c.x, c.z, o.x, o.z);
      if (dc > 18) continue;
      D.dragTried = true;
      // (not everyone runs out into the open for him)
      if (rnd() > 0.65 || D.bleed < 12) continue;
      w = c.dragging = o;
      c.dragPh = 'go'; c.dragT = 0; c.cover = null; c.crouch = false;
      D.helper = c;
      if (g.speech) g.speech.say(c, 'copDrag', { cd: 2, force: true });
      break;
    }
    if (!w) return false;
  }
  const D = w.downed;
  const stop = () => {
    if (w.downed) { w.downed.drag = null; w.downed.helper = null; }
    c.dragging = null; c.dragPh = null;
    return false;
  };
  if (!D || D.ph !== 'lie' || (D.drag !== c && D.helper !== c) || w.dead || w.removed || c.dead || c.rag || c.fly || c.downed || pol.wanted < 1) return stop();
  c.dragT += dt;
  const hx = Math.sin(w.heading), hz = Math.cos(w.heading);
  // His collar: a step past the head end.
  const gx = w.x - hx * 1.2, gz = w.z - hz * 1.2;
  if (c.dragPh === 'go') {
    const dg = dist(c.x, c.z, gx, gz);
    if (c.dragT > 9) return stop();
    c.speed = 5.4; c.anim = dg < 6 ? 'aim' : 'run';
    c.heading = dampAngle(c.heading, c.steerFree(Math.atan2(gx - c.x, gz - c.z), true, 1.2), 10, dt);
    if (!c.move(dt, true) && dg < 1.0) { c.x = gx; c.z = gz; }
    if (dg < 0.7) {
      // Where to: the far side of a car from the player, else straight away from him.
      const spot = g.cover.aiSpot(w, pl.x, pl.z);
      let tx, tz;
      if (spot && dist(spot.x, spot.z, w.x, w.z) < 11) { tx = spot.x; tz = spot.z; }
      else {
        const ux = w.x - pl.x, uz = w.z - pl.z, ul = Math.hypot(ux, uz) || 1;
        tx = w.x + ux / ul * 7; tz = w.z + uz / ul * 7;
      }
      c.dragTo = { x: tx, z: tz };
      c.dragPh = 'pull'; c.dragT = 0; c.dragStall = 0;
      D.drag = c; D.helper = null;
    }
    return true;
  }
  // Pulling: walking backwards towards the spot, the body in front.
  const to = c.dragTo, dl = dist(w.x, w.z, to.x, to.z);
  const back = Math.atan2(to.x - w.x, to.z - w.z);
  w.heading = dampAngle(w.heading, back + Math.PI, 3, dt);
  const fx = Math.sin(w.heading), fz = Math.cos(w.heading);
  const step = 1.45 * dt;
  const nx = w.x - fx * step, nz = w.z - fz * step;
  const free = !g.grid.blocked(nx - fx * 1.6, nz - fz * 1.6) && !g.grid.blocked(nx - fx * 1.0, nz - fz * 1.0);
  if (free) { w.x = nx; w.z = nz; c.dragStall = 0; } else c.dragStall += dt;
  c.x = w.x - fx * 0.98; c.z = w.z - fz * 0.98;
  c.heading = c.vh = w.heading;
  c.speed = free ? 1.45 : 0;
  // (one-handed at the player when he is in front)
  const d = dist(c.x, c.z, pl.x, pl.z), face = Math.atan2(pl.x - c.x, pl.z - c.z);
  const ahead = Math.abs(wrapAngle(face - c.heading)) < 0.9;
  const los = ahead && d < 40 && g.grid.lineOfSight(c.x, c.z, pl.x, pl.z);
  c.anim = los ? 'dragAim' : 'drag';
  if (los) {
    c.shootCd -= dt;
    if (c.shootCd <= 0) {
      c.shootCd = rnd.range(0.9, 1.6);
      const h0 = c.heading; c.heading = face;
      g.weapons.npcShoot(c, pl, 0.12 * clamp(1.3 - d / 35, 0.3, 1.1));
      c.heading = h0;
    }
  }
  if (dl < 0.5 || c.dragStall > 1.0 || c.dragT > 10) {
    D.safe = true;
    if (g.speech) g.speech.say(c, 'copDragDone', { cd: 2 });
    stop();
    c.shootCd = Math.max(c.shootCd || 0, 0.5);
  }
  return true;
}

export class Downed {
  constructor(game) { this.game = game; }

  // The player's gun on him (peds.aimedAt): once, a choice; most cops and
  // a fair share of gunmen give up, the others shoot back.
  aimed(p, dt) {
    const D = p.downed, g = this.game, pl = g.player;
    if (!D || D.ph !== 'lie' || D.give || D.decided || pl.weapon === 'fists') return;
    const d = dist(p.x, p.z, pl.x, pl.z);
    if (d > 10) return;
    D.aimedT += dt;
    if (D.aimedT < 0.7) return;
    D.decided = true;
    if (!D.gun || rnd() < (p.cop ? 0.65 : 0.45) + (d < 4 ? 0.2 : 0)) give(p, g);
    else { D.cd = Math.min(D.cd, 0.25); if (g.speech) g.speech.say(p, 'downedDefy', { cd: 2, force: true }); }
  }
}
