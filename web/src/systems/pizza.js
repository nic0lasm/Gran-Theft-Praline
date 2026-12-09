// Pizza Gone delivers for real. A pizza ordered on the phone comes on a
// red scooter: the rider (insulated bag on his back) rides to the kerb by
// the player, gets off with the box held flat on his forearm, walks up to
// him (to the driver's window if he sits in a car) and hands it over; then
// back on the scooter and away. The player moving on is followed (on foot
// for a short way, on the scooter beyond); indoors, the rider waits at the
// kerb a while and gives up (the money comes back). Hurt or threatened,
// he drops it all and runs.

import * as THREE from 'three';
import { spawnUnit, kerbOf, rerouteUnit, noProgress } from './rescue.js';
import { Driver } from './traffic.js';
import { dist, rand, dampAngle } from '../util.js';

// (matched to the wardrobe: a red jacket over dark trousers)
const OUTFIT = { skin: 0xc98e6a, hair: 0x2b1d14, top: 0x1d1f24, bottom: 0x23262c, shoes: 0x111111, hat: null, hairStyle: 'short', sleeves: 'long', jacket: 0xb3202a, legs: 'pants', hood: false, neck: 'crew', matchLook: true };
const PAINT = 0xc0262d;

// The box: plain board, the lid lettered.
let BOX_MATS = null;
export function boxMaterials() {
  if (BOX_MATS) return BOX_MATS;
  const side = new THREE.MeshStandardMaterial({ color: 0xcdb48a, roughness: 0.9 });
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#d6bf93'; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = '#b3202a'; x.lineWidth = 6; x.strokeRect(8, 8, 112, 112);
  x.fillStyle = '#b3202a'; x.textAlign = 'center'; x.font = 'bold 26px sans-serif';
  x.fillText('PIZZA', 64, 58); x.fillText('GONE', 64, 88);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const lid = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
  BOX_MATS = [side, side, side, side, lid, side];
  return BOX_MATS;
}
let BOX_GEO = null;
export function boxMesh() {
  if (!BOX_GEO) { BOX_GEO = new THREE.BoxGeometry(0.34, 0.34, 0.045); BOX_GEO.userData.shared = true; }
  const m = new THREE.Mesh(BOX_GEO, boxMaterials());
  m.userData.shared = true;
  m.castShadow = true;
  return m;
}

function walkTo(p, x, z, dt, near, speed = 1.7) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; return true; }
  p.speed = speed;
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

export class PizzaDelivery {
  constructor(game) {
    this.game = game;
    this.job = null;
  }

  reset() {
    if (this.job) this.dispose(this.job);
    this.job = null;
  }

  get busy() { return !!this.job; }

  // From the phone: true when a rider is on his way.
  order(name, price, heal) {
    const g = this.game, pl = g.player;
    if (this.job || g.interior) return false;
    const v = spawnUnit(g, 'scooter', PAINT, pl, kerbOf(g, pl), () => ({ ...OUTFIT }), 1);
    if (!v) return false;
    v.siren = false;
    v.rescue = true; // (kept by the traffic, out of its own errands)
    v.ai.cruise = 11;
    const r = v.crew[0];
    r.h.setDeliveryBag(0xb3202a);
    this.job = { v, r, name, price, heal, phase: 'drive', t: 0, T: 0, waitT: 0, h0: r.health };
    return true;
  }

  update(dt) {
    const J = this.job;
    if (!J) return;
    const g = this.game, pl = g.player, v = J.v, r = J.r;
    J.t += dt; J.T += dt;
    if (r.removed || r.dead) { this.fail(J, false); return; }
    // Hurt, knocked over, or a gun at him: the box dropped, off he runs.
    if (J.phase !== 'leave' && (r.rag || r.fly || r.hurtBy || r.health < J.h0 - 4 || (g.input.aiming() && !pl.vehicle && dist(r.x, r.z, pl.x, pl.z) < 18 && J.phase !== 'drive'))) { this.fail(J, true); return; }
    if (J.phase === 'drive') {
      if (v.removed || v.dead || v.driver !== r || !v.ai) { this.fail(J, false); return; }
      const goal = pl.vehicle || pl;
      const d = dist(v.x, v.z, goal.x, goal.z);
      if ((v.ai.pathT || 0) <= 0) v.ai.target = kerbOf(g, goal) || { x: goal.x, z: goal.z };
      if (noProgress(J, d, dt) && d > 30 && dist(v.x, v.z, pl.x, pl.z) > 45 && !g.traffic.inView(v, d)) rerouteUnit(g, v, goal);
      v.ai.cruise = d < 40 ? Math.max(4, d * 0.3) : 11;
      if (J.T > 120) { this.fail(J, false); return; }
      if (d < 7 + v.speed * 0.5 || (d < 20 && v.speed < 0.6 && J.T > 15)) {
        v.ai.mode = 'stop';
        if (v.speed < 0.8) this.dismount(J);
      }
      return;
    }
    if (J.phase === 'walk') {
      r.anim = 'cup';
      // Indoors: he waits by his scooter, on the phone, then gives up.
      if (g.interior) {
        J.waitT += dt;
        r.speed = 0; r.anim = 'phone';
        if (J.waitT > 45) this.fail(J, false, true);
        return;
      }
      J.waitT = 0;
      const car = pl.vehicle;
      const goal = car ? car.doorPoint(1) : pl;
      const dv = dist(r.x, r.z, v.x, v.z);
      // Gone too far for a walk: back on the scooter after him.
      if (dist(r.x, r.z, goal.x, goal.z) > 30 && dv < 40 && !v.removed && !v.dead && !v.driver) { this.mount(J, 'drive'); return; }
      if (J.T > 60) { this.fail(J, false, true); return; }
      // (held up by a corner: the way round, from the grid)
      const dg = dist(r.x, r.z, goal.x, goal.z);
      if (J.bestD === undefined || dg < J.bestD - 0.4) { J.bestD = dg; J.stuckT = 0; } else J.stuckT = (J.stuckT || 0) + dt;
      if (J.stuckT > 1.2 && !J.path) { J.path = g.grid.findPath(r.x, r.z, goal.x, goal.z, 8000, 0.45) || []; J.stuckT = 0; J.bestD = undefined; }
      if (J.path && J.path.length) {
        while (J.path.length > 1 && dist(r.x, r.z, J.path[0].x, J.path[0].z) < 0.8) J.path.shift();
        const w = J.path[0];
        if (dg < 2.5 || (J.path.length === 1 && dist(r.x, r.z, w.x, w.z) < 0.8)) J.path = null;
        else { walkTo(r, w.x, w.z, dt, 0.3, 1.7); return; }
      }
      if (walkTo(r, goal.x, goal.z, dt, car ? 0.6 : 1.15, car && car.speed > 2 ? 3.5 : 1.7)) {
        if (car && car.speed > 1) return;
        J.phase = 'give'; J.T = 0;
        if (g.speech) g.speech.say(r, 'pizzaHere', { force: true });
        pl.glanceAt(r.x, r.z, 1.5);
      }
      return;
    }
    if (J.phase === 'give') {
      r.speed = 0;
      const tx = pl.vehicle ? pl.vehicle.x : pl.x, tz = pl.vehicle ? pl.vehicle.z : pl.z;
      r.heading = r.vh = dampAngle(r.heading, Math.atan2(tx - r.x, tz - r.z), 9, dt);
      r.anim = J.given ? 'idle' : 'cup'; // (held out, then let go)
      if (J.T > 1.1 && !J.given) {
        J.given = true;
        if (r.h.cupMesh) r.h.cupMesh.visible = false;
        const before = pl.health;
        pl.health = Math.min(100, pl.health + J.heal);
        g.audio.chime();
        g.hud.toast(`Pizza Gone : votre ${J.name.split(' ')[0].toLowerCase()} est livrée ! (+${Math.round(pl.health - before)} santé)`);
        if (g.stats) g.stats.pizzas = (g.stats.pizzas || 0) + 1;
      }
      if (J.T > 1.9) {
        if (g.speech) g.speech.say(r, 'pizzaBye', { force: true });
        J.phase = 'back'; J.T = 0;
      }
      return;
    }
    if (J.phase === 'back') {
      r.anim = 'walk';
      if (v.removed || v.dead || v.driver) { this.release(J); return; }
      if (walkTo(r, v.x, v.z, dt, 1.2, 1.6) || J.T > 40) this.mount(J, 'leave');
      return;
    }
    if (J.phase === 'leave') {
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (v.removed || d > 140 || (J.T > 60 && !g.traffic.inView(v, d))) this.dispose(J);
    }
  }

  dismount(J) {
    const g = this.game, v = J.v, r = J.r;
    const p = v.doorPoint(-1);
    r.inVehicle = null;
    if (!g.grid.blocked(p.x, p.z)) { r.x = p.x; r.z = p.z; }
    r.heading = r.vh = v.heading;
    r.state = 'wander';
    r.brain = holdBrain;
    v.crew = []; v.driver = null; v.ai = null;
    v.vx = v.vz = 0; v.parked = true;
    // (the box out of the bag, flat on his forearm: worn as his "cup")
    if (!r.h.cupMesh) {
      const m = boxMesh();
      // (flat on the hand with the forearm level: the lid up)
      m.position.set(0, -0.34, -0.035);
      m.rotation.x = Math.PI;
      r.h.elbowR.add(m);
      r.h.cupMesh = m;
      if (r.h.avatar) r.h.avatar.hold(true);
    }
    r.anim = 'cup';
    J.phase = J.given ? 'back' : 'walk'; J.T = 0;
  }

  mount(J, phase) {
    const v = J.v, r = J.r;
    r.brain = null;
    r.inVehicle = v; v.driver = r; v.crew = [r];
    v.parked = false;
    v.ai = new Driver(v, { mode: phase === 'drive' ? 'follow' : 'cruise', cruise: phase === 'drive' ? 11 : 9 });
    if (phase === 'drive') v.ai.target = kerbOf(this.game, this.game.player.vehicle || this.game.player) || { x: this.game.player.x, z: this.game.player.z };
    if (phase === 'leave') v.rescue = false;
    r.sync();
    J.phase = phase; J.T = 0; J.best = undefined;
  }

  // Something went wrong. Scared: he runs (the pizza lost). Not found:
  // the money comes back.
  fail(J, scared, refund) {
    const g = this.game, r = J.r;
    if (!J.given && (refund || !scared)) {
      g.addMoney(J.price);
      g.hud.toast('Pizza Gone : « Le livreur ne vous a pas trouvé. Vous êtes remboursé. »');
    }
    if (scared && !r.removed && !r.dead && !r.inVehicle) {
      if (r.h.cupMesh) r.h.cupMesh.visible = false;
      r.brain = null; r.persistent = false;
      if (!r.rag && !r.fly) { r.state = 'flee'; r.threat = { x: g.player.x, z: g.player.z }; r.timer = 8; }
    }
    this.release(J);
  }

  // Off our hands: the rider a passer-by again, the scooter left where it is.
  release(J) {
    const r = J.r, v = J.v;
    if (!r.removed && !r.inVehicle) { if (r.brain === holdBrain) r.brain = null; r.persistent = false; }
    if (!v.removed) v.rescue = false;
    this.job = null;
  }

  dispose(J) {
    const g = this.game, v = J.v, r = J.r;
    if (!v.removed) {
      if (v.driver === r) { r.inVehicle = null; r.remove(); }
      g.removeVehicle(v);
    }
    this.job = null;
  }

  scare(x, z) {
    const J = this.job;
    if (J && J.phase !== 'drive' && J.phase !== 'leave' && dist(J.r.x, J.r.z, x, z) < 40) this.fail(J, true);
  }
}

// The rider on foot: driven from PizzaDelivery.update (this keeps the
// passer-by logic off him).
function holdBrain(p) { if (!p.anim) p.anim = 'idle'; }
