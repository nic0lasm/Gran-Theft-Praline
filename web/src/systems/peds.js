// Pedestrians: wander the sidewalks, react to violence, call the police.
// Cops on foot are pedestrians too, driven by the police system.

import * as THREE from 'three';
import { makeRagdoll } from './ragdoll.js';
import { GetUp } from './getup.js';
import { Humanoid, randomOutfit, COP_OUTFIT, disposeSome } from '../entities/humanoid.js';
import { T, Grid } from '../world/grid.js';
import { rand, wrapAngle, dist, clamp, dampAngle } from '../util.js';
import { rageBrain } from './roadRage.js';
import { WEAPONS } from './weapons.js';
import { WEATHER } from './weather.js';
import { reliefAt } from '../world/relief.js';
import { leanPose, turnLean } from '../entities/locomotion.js';
import { arand } from '../audio/arand.js';
import { canGoDown, goDown, settle as settleDowned, update as updateDowned } from './downed.js';
import { massOf } from '../entities/vehicle.js';
import { slowCars, wakeUnder, rolledOver, bowl } from './bodyContacts.js';
import { matrixStill, stillAt } from '../render/matrices.js';
const _dropV = new THREE.Vector3(), _dropW = new THREE.Vector3();

// Everyday states a passer-by can be in (anything violent interrupts them).
const PED_M = 75 / 1400; // a person, in the cars' unit of mass (entities/vehicle.js massOf)
const UP = new THREE.Vector3(0, 1, 0);
// Beside a car (±1, the side), within the sheet its wheels throw up.
// Which side of vehicle v (heading fx, fz) a sheet of water thrown `reach`
// metres out from its tyres meets someone at (x, z): 1 on the car's +x
// side (its left), -1 on the other, 0 neither.
function splashSide(v, fx, fz, x, z, reach) {
  const dx = x - v.x, dz = z - v.z, R = v.halfW + reach;
  if (Math.abs(dx) > R + v.halfL || Math.abs(dz) > R + v.halfL) return 0;
  const along = dx * fx + dz * fz, lat = dx * fz - dz * fx, al = Math.abs(lat);
  if (along > v.halfL + 0.4 * reach || along < -v.halfL || al < v.halfW + 0.1 || al > R) return 0;
  return lat > 0 ? 1 : -1;
}

export const CALM = new Set(['feed', 'peek', 'grab', 'toShelter', 'shelter', 'toBody', 'aid', 'toAtm', 'atm', 'enter', 'wander', 'idle', 'watch', 'film', 'toBench', 'sit', 'chat', 'window', 'smoke', 'call', 'dodge', 'toCross', 'waitCross', 'crossing', 'board', 'follow', 'hail', 'cab', 'kiss']);

// Daytime crowd around the player by quality level (fewer by night and in
// the rain). Far ones are frozen and drawn by the batched simple body.
const CROWD = { ultra: 120, haute: 95, basse: 60 };
const SPAWN_MS = 4; // time for new passers-by per frame

// Pedestrian crossings at the traffic lights (world/streetFurniture.js), in
// 32 m buckets, built once.
const XING_CELL = 32;
const xingIndex = new WeakMap();
export function crossingsNear(game, x, z) {
  const fur = game.world.furniture;
  if (!fur || !fur.crossings) return [];
  let idx = xingIndex.get(fur);
  if (!idx) {
    idx = new Map();
    const put = (c, px, pz) => {
      const k = Math.floor(px / XING_CELL) + ',' + Math.floor(pz / XING_CELL);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(c);
    };
    for (const c of fur.crossings) { put(c, c.ax, c.az); put(c, c.bx, c.bz); }
    xingIndex.set(fur, idx);
  }
  const out = [], cx = Math.floor(x / XING_CELL), cz = Math.floor(z / XING_CELL);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const l = idx.get((cx + i) + ',' + (cz + j)); if (l) for (const c of l) if (!out.includes(c)) out.push(c); }
  return out;
}

let nextId = 1;

// Body part (active ragdoll index) at a height above the feet.
function partAt(y = 1.2) {
  return y > 1.55 ? 2 : y > 1.0 ? 1 : y > 0.75 ? 0 : y > 0.45 ? (rand() < 0.5 ? 7 : 9) : (rand() < 0.5 ? 8 : 10);
}

export class Ped {
  constructor(game, x, z, opts = {}) {
    this.id = nextId++;
    this.game = game;
    this.cop = !!opts.cop;
    this.bold = !this.cop && (this.id * 7919) % 10 < 3; // crosses on red when it is clear
    this.outfit = opts.outfit || (this.cop ? COP_OUTFIT : randomOutfit());
    this.h = new Humanoid(this.outfit);
    this.x = x; this.z = z;
    this.heading = rand() * Math.PI * 2;
    this.speed = 0;
    // What the body does, lagging what the mind wants: the facing turns at
    // a limited rate and the pace builds up and dies down over a stride.
    this.vh = this.heading; this.vs = 0; this.lean = null;
    this.health = this.cop ? 120 : 60;
    this.state = 'wander';
    this.timer = rand.range(2, 6);
    this.threat = null;
    this.dead = false;
    this.deadTime = 0;
    this.y = 0; this.fly = null; this.rag = null;
    this.movedF = 0; // (the frame it was last placed or posed in: matrices.js)
    this.inVehicle = null;
    this.radius = 0.35;
    this.shootCd = rand.range(0.5, 1.5);
    this.punchT = 0;
    this.umbrellaK = rand();
    this.persistent = !!opts.persistent;
    this.name = opts.name || null;
    this.h.gun.visible = this.cop;
    game.scene.add(this.h.root);
    this.sync();
  }

  sync() {
    const r = this.h.root;
    // (placed or posed in this frame: its matrices are walked, matrices.js)
    this.movedF = matrixStill.frame;
    if (r._stillF !== 0) r._stillF = 0;
    if (this.inVehicle) {
      const v = this.inVehicle;
      const crew = v.crew ? v.crew.indexOf(this) : -1;
      // A gun at the window: hands up off the wheel.
      this.h.handsUp = !!(v.ai && v.ai.mode === 'holdup' && v.ai.holdT > 0.25);
      v.seat(this.h, v.driver === this ? 0 : this.seatIdx ?? (crew > 0 ? crew : 1));
      if (this.dead) {
        // Slumped in the seat, head forward, arms fallen.
        const h = this.h;
        h.torso.rotation.x = 0.45; h.torso.rotation.z = 0.15; h.head.rotation.x = 0.55; h.head.rotation.y = 0.3;
        h.armL.rotation.x = h.armR.rotation.x = -0.35; h.elbowL.rotation.x = h.elbowR.rotation.x = -0.2;
      }
      return;
    }
    if (r.parent !== this.game.scene) this.game.scene.add(r);
    r.visible = true;
    r.rotation.order = 'YXZ';
    if (this.rag || this.getup) return; // the ragdoll (or getting up) places the body
    leanPose(r, this.vh ?? this.heading, this.lean);
    r.position.set(this.x, (this.metroY || 0) + (this.liftY || 0), this.z);
  }

  remove() {
    if (this.rag) { this.rag.dispose(); this.rag = null; }
    this.releaseActivity();
    this.h.root.removeFromParent();
    this.h.dispose();
    this.removed = true;
  }

  damage(amount, from = null, kind = 'bullet') {
    const d = this.hitDir, hitPart = this.hitPart;
    this.hitDir = null;
    if (this.dead) {
      // Shots into a body on the ground still move it.
      if (d && this.rag && this.rag.physical) this.rag.hit(partAt(this.hitY), d.x * 45, 5, d.z * 45);
      return;
    }
    // (Jo, the partner, wears a vest: other people's bullets hurt her less)
    if (this.ally && from !== 'player') amount *= 0.6;
    this.health -= amount;
    const g = this.game;
    // (Jo: her own reactions, see systems/partner.js)
    if (this.ally && g.partner) g.partner.hurt(this, amount, from);
    // (the voice: a grunt, a cry when it is bad)
    if (this.health > 0 && amount >= 4 && !this.inVehicle && !g.interior) g.audio.vocal(this.health < 30 ? 'scream' : 'hurt', this.outfit && this.outfit.female, this.x, this.z, 1, this);
    if (d && this.health > 0) {
      // Hit reaction: the blow jolts the body and pushes it back a step;
      // a heavy one (or a leg shot at a run) knocks the person over.
      const l = Math.hypot(d.x, d.z) || 1, nx = d.x / l, nz = d.z / l;
      const y = this.hitY ?? 1.2, part = this.hitPart === 'arm' ? 'chest' : y > 1.55 ? 'head' : y < 0.85 ? 'legs' : 'chest';
      const k = Math.min(1, (this.hitDmg || amount) / 30);
      if (!this.rag && !this.getup && !this.inVehicle && (k > 0.85 && rand() < 0.6 || part === 'legs' && this.vs > 3 && rand() < 0.5)) {
        this.fly = { vx: nx * (1.5 + 2 * k), vz: nz * (1.5 + 2 * k), vy: 0.3, spin: part === 'legs' ? 4 : 1 };
      } else if (this.rag && this.rag.physical) this.rag.hit(partAt(y), nx * 60 * k, 0, nz * 60 * k);
      else {
        this.h.flinch(nx, nz, 0.45 + 0.55 * k, part, this.vh ?? this.heading);
        this.shove = { x: nx * (0.8 + 1.5 * k), z: nz * (0.8 + 1.5 * k) };
      }
    }
    // A round in the leg: a limp for a while. In the arm: the gun (or the
    // knife) knocked out of the hand.
    if (this.health > 0 && kind === 'bullet' && this.hitPart) {
      if (this.hitPart === 'legs') { this.legT = rand.range(20, 40); if (g.speech && rand() < 0.5) g.speech.say(this, 'legShot', { cd: 3 }); }
      else if (this.hitPart === 'arm') this.disarm();
    }
    this.hitPart = null;
    // (no one calls the police for a thief being stopped with bare fists)
    if (from === 'player' && !this.ally && !((this.criminal || this.swungAt) && kind === 'assault')) {
      g.police.crime(this.cop ? 3 : 1, this.x, this.z, this.cop ? 'cop' : kind);
    } else if (from === 'ally') g.police.crime(this.cop ? 2 : 1, this.x, this.z, this.cop ? 'cop' : 'assault');
    // Badly hit but alive: down on the ground, curled up, bleeding, and
    // gone in half a minute unless the SAMU gets there first.
    if (this.health > 0 && this.health < 30 && kind === 'bullet' && !this.cop && !this.persistent && !this.inVehicle && !this.wounded && !this.brain && !g.interior && rand() < 0.55) {
      this.wounded = true; this.bleedT = rand.range(50, 80); this.moanT = rand.range(0.8, 2);
      if (!this.rag && !this.fly) {
        const l = d ? Math.hypot(d.x, d.z) || 1 : 1;
        this.fly = { vx: d ? d.x / l * 1.6 : 0, vz: d ? d.z / l * 1.6 : 0, vy: 0.2, spin: 1.5 };
      }
      g.events.emit('pedWounded', this);
    }
    // An armed man (cop, gunman, guard) badly hit: down on his back, still
    // fighting from the ground (systems/downed.js).
    if (canGoDown(this, g, kind, hitPart)) goDown(this, d);
    if (d) { this.lastHit = d; this.lastHitY = this.hitY; } else this.lastHit = null;
    // (Jo is not killed: down on the ground, to be got up)
    if (this.health <= 0 && this.ally && g.partner && g.partner.down(this)) return;
    if (this.health <= 0) this.die(from);
    else if (this.brain) this.hurtBy = from;
    else if (!this.cop && kind === 'assault' && from === 'player' && g.player.weapon === 'fists' && !this.persistent && this.health > 25 && rand() < 0.35) {
      // Punched by an unarmed man: some hit back.
      this.releaseActivity();
      this.brain = rageBrain; this.rageT = 0; this.rageCd = 0.9;
      if (g.speech) g.speech.say(this, 'rage', { cd: 3, force: true });
    } else if (!this.cop) {
      this.state = 'flee';
      this.threat = { x: g.player.x, z: g.player.z };
      this.timer = 12;
    }
  }

  // Shot in the arm while armed: the weapon flies out of the hand. A gun
  // is picked up again (or another drawn) after a few seconds ducked; a
  // knife is gone.
  disarm() {
    const g = this.game;
    if (!this.h.gun.visible || this.disarmT > 0 || this.inVehicle) return;
    const knife = !!this.knife;
    const armed = this.cop || this.swat || this.gunSound || knife;
    if (!armed) return;
    const wpn = knife ? 'knife' : this.swat ? 'rifle' : WEAPONS[this.gunSound] && !WEAPONS[this.gunSound].melee ? this.gunSound : 'pistol';
    this.h.gun.visible = false;
    this.droppedGun = g.pickups.dropCash(this.x, this.z, 0, wpn, this.y || 0, wpn === 'rifle' ? 30 : wpn === 'shotgun' ? 6 : 12);
    if (knife) { this.knife = false; this.disarmT = 0; }
    else this.disarmT = rand.range(5, 8);
    g.audio.tone(900, 0.05, 0.05, 'square');
    if (g.speech) g.speech.say(this, 'disarmed', { cd: 2, force: true });
    if (g.stats) g.stats.disarms = (g.stats.disarms || 0) + 1;
  }

  rearm() {
    const g = this.game, it = this.droppedGun;
    this.droppedGun = null;
    if (this.dead || this.rag || this.inVehicle) return;
    // (back to the gun if it is still lying there: picked up)
    if (it && it.active && dist(it.x, it.z, this.x, this.z) < 10) g.pickups.remove(it);
    this.h.gun.visible = true;
  }

  die(from) {
    if (!this.dead && !this.inVehicle && !this.game.interior && arand() < 0.7) this.game.audio.vocal(arand() < 0.45 ? 'scream' : 'hurt', this.outfit && this.outfit.female, this.x, this.z, 1, this);
    this.killer = from;
    this.dead = true;
    this.wounded = false;
    if (this.downed) { for (const c of [this.downed.drag, this.downed.helper]) if (c && c.dragging === this) c.dragging = null; this.downed = null; }
    if (this.dragging) { const D = this.dragging.downed; if (D) { D.drag = null; D.helper = null; } this.dragging = null; }
    this.health = 0;
    this.state = 'dead';
    this.speed = 0;
    this.deadTime = 0;
    this.h.gun.visible = false;
    if (from === 'player') {
      const g = this.game;
      g.stats.kills++;
      if (this.cop) g.stats.copKills++;
      g.police.crime(this.cop ? 4 : 2, this.x, this.z, this.cop ? 'copkill' : 'murder');
      // (what he had on him falls: a cop's or a gunman's gun, the knife of
      // a street fighter, some cash)
      const armed = this.cop || this.swat || this.gunSound || this.knife;
      const wpn = this.knife ? 'knife' : this.swat ? 'rifle' : armed ? (WEAPONS[this.gunSound] && !WEAPONS[this.gunSound].melee ? this.gunSound : 'pistol') : null;
      // (the cash stays in the pockets: crouch and search the body, loot.js;
      // where a body cannot be searched, the notes still fall)
      const pocket = g.loot && g.bodies && g.bodies.ready && !this.inVehicle;
      if (armed || rand() < 0.45) g.pickups.dropCash(this.x, this.z, this.cop || this.swat ? 0 : rand() < 0.7 ? (pocket ? (rand.int(10, 80), 0) : rand.int(10, 80)) : 0, armed && rand() < 0.85 ? wpn : null, this.y || 0, wpn === 'rifle' ? 30 : wpn === 'shotgun' ? 6 : 12);
    } else if (from === 'ally') {
      // (shot by Jo, his partner: on his account all the same)
      this.game.police.crime(this.cop ? 3 : 2, this.x, this.z, this.cop ? 'copkill' : 'murder');
    }
    // The body falls for real: pushed away from the shooter, tipping over.
    if (this.rag) this.rag.alive = false;
    this.getup = null;
    if (!this.inVehicle && !this.rag) {
      const g = this.game, pl = g.player, hd = this.lastHit;
      let dx = this.x - pl.x, dz = this.z - pl.z, d = Math.hypot(dx, dz);
      if (hd) { dx = hd.x; dz = hd.z; d = Math.hypot(dx, dz) || 1; }
      else if (from !== 'player' || d < 0.01) { const a = rand() * Math.PI * 2; dx = Math.sin(a); dz = Math.cos(a); d = 1; }
      // Carried by the stride, pushed by the shot; the physical body gets
      // the bullet where it struck and crumples by itself.
      const phys = g.bodies && g.bodies.ready;
      const run = this.vs || 0, fx = Math.sin(this.vh ?? this.heading) * run, fz = Math.cos(this.vh ?? this.heading) * run;
      const push = phys ? 0.6 : 1.4;
      this.startRag(fx * 0.8 + dx / d * push, phys ? 0 : 0.4, fz * 0.8 + dz / d * push, phys ? 0.3 + rand() * 0.6 : 1.5 + rand() * 1.5);
      if (phys && this.rag && this.rag.physical && hd) this.rag.hit(partAt(this.lastHitY), dx / d * 70, 0, dz / d * 70);
    }
    this.game.events.emit('pedDied', this);
  }

  // A fast car coming straight at us: a moment to take it in, then a run
  // aside if there is time, else a dive (the body flies, lands and gets up).
  dodgeCars(dt) {
    const g = this.game;
    let threat = null, tti = 0, lat = 0, ux = 0, uz = 0;
    for (const v of g.peds.fastPeople || g.peds.fast) {
      const dx = this.x - v.x, dz = this.z - v.z;
      if (dx > 45 || dx < -45 || dz > 45 || dz < -45) continue;
      const sp = v.speed;
      if (sp < 7 || v.def.cycle || v.isBoat) continue;
      const vx = v.vx / sp, vz = v.vz / sp, along = dx * vx + dz * vz;
      if (along < v.halfL * 0.5 || along > v.halfL + sp * 1.5) continue;
      const l = dx * vz - dz * vx;
      if (Math.abs(l) > v.halfW + 0.75) continue;
      const t = (along - v.halfL) / sp;
      if (!threat || t < tti) { threat = v; tti = t; lat = l; ux = vx; uz = vz; }
    }
    if (!threat) { this.diveT = 0; return; }
    // (how long it takes to see it coming: the bold and the young are quicker)
    if (!(this.diveT > 0)) { this.diveT = (this.bold ? 0.18 : 0.3) + rand() * 0.3; return; }
    if ((this.diveT -= dt) > 0) return;
    this.diveT = 0;
    const side = Math.sign(lat) || (rand() < 0.5 ? -1 : 1), ax = uz * side, az = -ux * side;
    const sp = g.speech;
    if (tti > 0.75 && this.state !== 'sit') {
      // Time enough: a sprint out of its way.
      this.releaseActivity();
      this.state = 'dodge'; this.timer = 0.9;
      this.heading = Math.atan2(ax + ux * 0.3, az + uz * 0.3);
      if (sp) sp.say(this, 'nearMiss', { cd: 3 });
      return;
    }
    // A dive: off the feet, sideways and a little forward, arms out.
    this.releaseActivity();
    this.heading = this.vh = Math.atan2(ax, az);
    const h = this.h;
    leanPose(h.root, this.vh, 0);
    h.armL.rotation.x = h.armR.rotation.x = -2.7; h.elbowL.rotation.x = h.elbowR.rotation.x = -0.2;
    h.root.updateMatrixWorld(true);
    // (the spin pitches the head over towards where the body flies: flat out)
    this.fly = { vx: ax * rand.range(4, 5) - ux * 0.6, vy: rand.range(2.2, 2.8), vz: az * rand.range(4, 5) - uz * 0.6, spin: rand.range(3.2, 3.8) };
    this.state = 'flee'; this.threat = { x: threat.x, z: threat.z }; this.timer = rand.range(3, 6);
    if (sp) sp.say(this, 'nearMiss', { cd: 3 });
    if (threat === g.player.vehicle && g.peds.spectate) g.peds.spectate(this.x, this.z, 20, 1);
  }

  startRag(vx, vy, vz, spin) {
    this.h.setUmbrella(false);
    this.h.gun.visible = false;
    this.releaseActivity();
    this.getup = null;
    this.rag = makeRagdoll(this.game, this.h, { x: vx, y: vy, z: vz }, spin, 0, { alive: !this.dead });
  }

  // A body taken by the arms (player.startDrag): back into the physics if
  // it had come to rest (its pose held as it lay).
  grabBody(by) {
    if (!this.dead || !this.rag) return false;
    if (!this.rag.rag && !this.wakeBody()) return false;
    this.dragBy = by;
    return true;
  }

  // A body at rest (its pose held, out of the physics) taken back into it:
  // dragged, or a car about to roll over it (bodyContacts.js wakeUnder).
  wakeBody() {
    if (!this.dead || !this.rag || this.rag.rag) return false;
    const r = makeRagdoll(this.game, this.h, { x: 0, y: 0, z: 0 }, 0, 0, { alive: false });
    if (!r.physical || !r.rag) { if (r.dispose) r.dispose(); return false; }
    if (this.rag.dispose) this.rag.dispose();
    this.rag = r;
    r.tone = 0;
    this.flyBy = null;
    return true;
  }

  pullBody(x, y, z, heading, vx, vz) {
    if (this.rag && this.rag.pull) this.rag.pull(x, y, z, heading, vx, vz);
  }

  dropBody() {
    this.dragBy = null;
    if (this.rag) this.rag.held = false;
  }

  // Ragdoll: thrown, fallen, lying. The living get up once it settles.
  updateRag(dt) {
    const f = this.fly;
    if (f) {
      if (this.rag) this.rag.kick({ x: f.vx, y: f.vy, z: f.vz }, f.spin);
      else this.startRag(f.vx, f.vy, f.vz, f.spin);
      if (f.car && this.rag.struck) this.rag.struck(f.car.vx, f.car.vz);
      this.fly = null;
    }
    // (lying still out of the physics, a car coming: back into it, so the
    // wheels go over the body; bodyContacts.js)
    if (this.dead && !this.rag.rag && this.rag.physical) wakeUnder(this, this.game);
    const r = this.rag;
    r.update(dt);
    // Flying: it knocks down whoever is in its way.
    if (r.rag && !r.down) bowl(this.game, this, r, this.flyBy || null);
    else if (!this.dead && (this.wounded || this.ko > 0)) { rolledOver(this, this.game, this.game.peds.slow); rolledOver(this, this.game, this.game.peds.fast); }
    this.x = r.x; this.z = r.z; this.y = 0;
    this.h.animState = 'ragdoll';
    this.h.touch();
    // Gone into a river (physics.js water()): the living swim off (river.js
    // takeSwimmer), the wounded and the shot down drown, the dead float on.
    if (r.inWater && !this.dead) {
      if (this.wounded || this.downed || this.ko > 0) { this.wounded = false; this.die(null); }
      else if (this.game.river && this.game.river.takeSwimmer(this)) return;
    } else if (r.wet && r.asleep && !this.dead && !this.wounded && !this.downed) {
      // (come down on a péniche or a pontoon: back onto the quai)
      const s = this.game.safeGround.spot(r.x, r.z, 'péniche');
      r.dispose(); this.rag = null;
      this.h.body.rotation.set(0, 0, 0); this.h.body.position.set(0, 0, 0);
      this.x = s.x; this.z = s.z; this.y = 0; this.state = 'flee'; this.threat = { x: s.x, z: s.z }; this.timer = 6;
      this.sync();
      return;
    }
    if (this.dead) {
      this.deadTime += dt;
      // Once the body lies still, a pool spreads under it (not for the
      // ones run over in a crowd far away, nor indoors, nor in the water).
      if (r.asleep && !this.pooled && !this.game.interior && this.y < 0.3 && !r.wet) {
        this.pooled = true;
        if (this.bled !== false && Math.hypot(this.x - this.game.player.x, this.z - this.game.player.z) < 80) {
          this.game.effects.splat(new THREE.Vector3(this.x, 0, this.z), UP, rand.range(1.0, 1.6), rand.range(6, 10));
        }
      }
      return;
    }
    if (this.wounded) { this.writhe(dt); return; }
    if (this.downed) {
      // Shot down: once the body has settled, on his back for the rest.
      const D = this.downed;
      if (D.ph !== 'fall') { D.ph = 'fall'; D.ft = 0; }
      if (r.asleep || (D.ft += dt) > 3.5) settleDowned(this);
      return;
    }
    // Knocked out: lies there a while before coming round.
    if (this.ko > 0) { this.ko -= dt; if (this.ko > 0) return; }
    if (r.asleep) {
      // Get up, from the way the body lies.
      const u = r.getUp();
      r.dispose();
      this.rag = null; this.flyBy = null;
      this.getup = new GetUp(this.h, u, 0);
      this.x = this.getup.x; this.z = this.getup.z;
      this.heading = this.vh = this.getup.heading;
      this.vs = 0;
    }
  }

  // Wounded on the ground: moans, a hand moving now and then, blood
  // spreading; dies when the time runs out.
  writhe(dt) {
    const g = this.game, r = this.rag;
    this.bleedT -= dt;
    const near = Math.hypot(this.x - g.player.x, this.z - g.player.z) < 60;
    if (r.asleep && !this.bledW && !g.interior && near) {
      this.bledW = true;
      g.effects.splat(new THREE.Vector3(this.x, 0, this.z), UP, rand.range(0.7, 1.1), rand.range(14, 22));
    }
    if ((this.moanT -= dt) <= 0) {
      this.moanT = rand.range(2.5, 5.5);
      if (near && r.physical) r.hit(rand() < 0.5 ? 4 : 6, rand.range(-6, 6), 10, rand.range(-6, 6));
      if (near && g.speech && rand() < 0.6) g.speech.say(this, 'hurt', { cd: 4 });
    }
    if (this.bleedT <= 0) { this.wounded = false; this.die(null); }
  }

  updateGetUp(dt) {
    const gu = this.getup;
    const done = gu.update(dt);
    this.h.animState = 'getup'; this.h.animSpeed = 0; this.h.animClock = (this.h.animClock || 0) + dt;
    this.h.touch();
    if (!done) return;
    this.getup = null;
    this.h.body.rotation.set(0, 0, 0); this.h.body.position.set(0, 0, 0);
    // (a drunk who fell over by himself just carries on)
    // (and one who slipped on the ice, a little shaken)
    if ((this.drunk && this.drunk.fell) || this.iceFell) { if (this.drunk) this.drunk.fell = false; this.iceFell = false; this.state = 'wander'; this.timer = rand.range(2, 5); }
    else { this.state = 'flee'; this.threat = { x: this.x, z: this.z }; this.timer = 10; }
    this.sync();
  }

  // Simple movement with grid collision; returns false if blocked.
  move(dt, allowRoad = true) {
    const g = this.game.grid;
    this.moved = true;
    // Built-up pace, and slower while the body still faces away.
    const sp = this.vs * Math.max(0.2, Math.cos(wrapAngle(this.heading - this.vh)));
    const nx = this.x + Math.sin(this.heading) * sp * dt;
    const nz = this.z + Math.cos(this.heading) * sp * dt;
    const t = g.type(nx, nz);
    const lookT = g.type(nx + Math.sin(this.heading) * 0.6, nz + Math.cos(this.heading) * 0.6);
    if (g.constructor.blocks(t) || g.constructor.blocks(lookT) || (!allowRoad && (lookT === T.ROAD))) return false;
    this.x = nx; this.z = nz;
    return true;
  }

  // Pick a free heading close to `pref` (sidewalk-only unless allowRoad).
  steerFree(pref, allowRoad, look = 2.5) {
    const g = this.game.grid;
    let best = pref, bestScore = -Infinity;
    for (let k = 0; k < 12; k++) {
      const a = pref + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6);
      const dx = Math.sin(a), dz = Math.cos(a);
      let ok = true;
      for (let s = 0.7; s <= look; s += 0.6) {
        const t = g.type(this.x + dx * s, this.z + dz * s);
        if (g.constructor.blocks(t) || (!allowRoad && t === T.ROAD)) { ok = false; break; }
      }
      if (ok) {
        const score = -Math.abs(wrapAngle(a - pref));
        if (score > bestScore) { bestScore = score; best = a; }
      }
    }
    return bestScore === -Infinity ? pref + Math.PI : best;
  }

  update(dt) {
    if (this.suppT > 0) this.suppT -= dt;
    if (this.inVehicle) {
      this.x = this.inVehicle.x; this.z = this.inVehicle.z;
      this.sync();
      return;
    }
    if (this.h.carryHidden) this.h.hideCarry(false);
    const g = this.game;
    // Pulled out of the metro stairs by something else (a blast, a fright):
    // gone down below, or back on the pavement.
    if (this.metroY && this.state !== 'metroDown' && this.state !== 'metroUp') {
      if (this.metroY < -0.8 && !this.dead) { this.remove(); return; }
      this.metroY = 0;
    }
    // Running for their life (not just hurrying off): a shopping bag is let go.
    if (this.state === 'flee' && this.lastSt !== 'flee' && this.timer > 3.8 && this.h.carry.length) this.dropBag();
    if (this.cup && (this.state === 'flee' || this.state === 'dodge' || this.fly || this.dead || this.inVehicle) && this.lastSt !== this.state) this.dropCup();
    this.lastSt = this.state;
    let anim = 'walk';
    if ((this.dead || this.fly) && (this.bench || this.partner || this.atm || this.aidOf)) this.releaseActivity();
    // Cars hitting pedestrians: the body is thrown, tumbles, bounces, slides.
    if (!this.fly && !(this.rag && this.rag.physical)) {
      for (const v of g.peds.fastPeople || g.peds.fast || g.vehicles) {
        // (nowhere near: no square root, no sine, for the forty cars on the move)
        const r = v.halfL + 1;
        if (v.x - this.x > r || this.x - v.x > r || v.z - this.z > r || this.z - v.z > r) continue;
        if (v.speed < (this.dead ? 6 : 3.5)) continue;
        // A physical body is made just before the bumper arrives, so the car
        // itself throws it (onto the bonnet); the old body waits for contact.
        const ahead = this.game.bodies && this.game.bodies.ready ? 0.04 : 0;
        if (!v.contains(this.x - v.vx * ahead, this.z - v.vz * ahead, 0.3)) continue;
        const sp = v.speed;
        const fromPlayer = v === g.player.vehicle;
        this.flyBy = fromPlayer ? 'player' : null;
        this.fly = ahead
          ? { vx: 0, vz: 0, vy: 0, spin: 0, car: { vx: v.vx, vz: v.vz } }
          : {
            vx: v.vx * 1.05 + rand.range(-1.5, 1.5), vz: v.vz * 1.05 + rand.range(-1.5, 1.5),
            vy: 1.5 + sp * 0.17, spin: (rand() < 0.5 ? -1 : 1) * (3 + sp * 0.25),
          };
        g.audio.punch();
        g.effects.blood(new THREE.Vector3(this.x, 1, this.z));
        if (!this.dead) this.damage(sp * 9, fromPlayer ? 'player' : null, 'runover');
        g.peds.spectate(this.x, this.z, 30, 2);
        // The body marks the car: the bonnet dented where it struck and,
        // above city speeds, the head stars the windscreen.
        if (!v.def.bike && !v.isBoat && v.dent) {
          const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
          const along = (this.x - v.x) * fx + (this.z - v.z) * fz;
          if (along > v.halfL * 0.3) {
            v.dent(this.x, this.z, Math.min(6.5, 2 + sp * 0.25));
            if (sp > 9 && v.crackScreen && !v.screenBroken) v.crackScreen();
          }
        }
        // (the body takes its share of the momentum, ~75 kg against the
        // vehicle's: a car hardly slows, a scooter loses a good part; a
        // car the physics engine drives is slowed by the body itself)
        // A rider of the traffic into someone at more than a run: he comes
        // off too (systems/bikeSpills.js).
        if (v.def.bike && !v.def.skate && v.driver && v.driver !== 'player' && sp > 4.5 && !v.spillHit) v.spillHit = { kind: 'ped', vx: v.vx, vz: v.vz, k: sp, by: null };
        if (!(ahead && v.dyn)) { const keep = 1 - PED_M / (massOf(v) + PED_M); v.vx *= keep; v.vz *= keep; }
        v.bump = Math.min(1, sp * 0.03);
        break;
      }
      // Slower, at a walk: pushed out of the way, staggering, or off the
      // feet onto the bonnet (bodyContacts.js).
      if (!this.fly && !this.rag && !this.dead && !this.downed && !this.getup && !this.hostage && !this.inVehicle) slowCars(this, g);
    }
    if (!this.fly && !this.rag && !this.dead && !this.downed && !this.hostage && !this.persistent && (g.peds.fastPeople || g.peds.fast) && (g.peds.fastPeople || g.peds.fast).length) this.dodgeCars(dt);
    if (this.fly || this.rag) { this.updateRag(dt); return; }
    if (this.getup) { this.updateGetUp(dt); return; }
    if (this.downed) { rolledOver(this, g, g.peds.slow); rolledOver(this, g, g.peds.fast); updateDowned(this, dt); return; }
    if (this.dead) {
      this.deadTime += dt;
      this.h.animate(dt, 0, 'dead');
      this.sync();
      return;
    }
    if (this.hostage) {
      // Held as a shield: the player carries us (entities/player.js).
      const sh = g.player.shield;
      if (sh && sh.ped === this && !g.player.dead && !g.player.rag) {
        this.speed = 0; this.vh = this.heading;
        this.h.animate(dt, g.player.speed, 'hands');
        if (rand() < dt * 0.25 && g.speech) g.speech.say(this, 'hostage', { cd: 5 });
        this.sync();
        return;
      }
      if (sh && sh.ped === this) g.player.releaseShield(false);
      this.hostage = false; this.state = 'flee'; this.threat = { x: g.player.x, z: g.player.z }; this.timer = 10;
    }
    if (this.wrestT > 0) {
      // Fighting the player for his gun (player.updateWrest leads it).
      this.wrestT -= dt;
      this.speed = 0; this.vs = 0;
      anim = 'wrest';
    } else if (this.stunT > 0) {
      // Dazed by a blow: a moment before running or hitting back.
      this.stunT -= dt;
      this.vs = Math.max(0, (this.vs || 0) - dt * 10);
      anim = 'idle';
    } else if (this.brain) {
      // Scripted people (mission gunmen, a boss giving up): their own logic.
      this.brain(this, dt);
      anim = this.anim || 'idle';
    } else if (this.cop) {
      g.police.copUpdate(this, dt);
      anim = this.anim || 'walk';
    } else {
      this.civilianUpdate(dt);
      anim = this.anim;
    }
    this.punchT = Math.max(0, this.punchT - dt);
    if (this.shove) {
      // Staggered: carried back a step or two, the feet catching up.
      const sh = this.shove;
      const nx = this.x + sh.x * dt, nz = this.z + sh.z * dt;
      if (!g.grid.blocked(nx, nz)) { this.x = nx; this.z = nz; }
      const k = Math.exp(-6 * dt);
      sh.x *= k; sh.z *= k;
      if (Math.hypot(sh.x, sh.z) < 0.1) this.shove = null;
    }
    this.gait(dt);
    if (!this.cop && !this.persistent && !this.dead) this.react(dt);
    if (!this.cop && !this.persistent) {
      // In the rain, most people open an umbrella; the others hurry.
      const want = WEATHER.rain > 0.2 && this.umbrellaK < 0.6 && !g.interior && !this.pram && !this.lostUmb &&
        (this.state === 'wander' || this.state === 'idle' || this.state === 'phone' || this.state === 'toCross' || this.state === 'waitCross' || this.state === 'crossing');
      if (want !== !!(this.h.umbrella && this.h.umbrella.visible)) this.h.setUmbrella(want);
    }
    // Far from the camera the simple body is posed at 30 or 20 Hz (its
    // limbs are a few pixels; the root still moves every frame).
    // Out of the view (behind or well to the side of the camera, a few
    // metres off) the pose only feeds the shadows: 15 Hz.
    const cam = g.camera.position, cdx = this.x - cam.x, cdz = this.z - cam.z, cd2 = cdx * cdx + cdz * cdz;
    const yaw = g.cam.yaw, out = cd2 > 25 && -(cdx * Math.sin(yaw) + cdz * Math.cos(yaw)) < 0.3 * Math.sqrt(cd2);
    const every = out ? 4 : this.h.avatar || cd2 < 1600 ? 1 : cd2 < 6400 ? 2 : 3;
    this.animAcc = (this.animAcc || 0) + dt;
    // (out of the view the body is placed with the pose, 15 times a second)
    // (neither posed nor placed: its tree, as it stands since the last
    // frame's matrices, is passed over by the next one, matrices.js; not
    // with an avatar on, which avatarFrame poses on its own)
    if ((this.animN = (this.animN || 0) + 1) < every) { if (!out) this.sync(); else if (!this.h.avatar && this.movedF !== matrixStill.frame) stillAt(this.h.root); return; }
    const adt = this.animAcc;
    this.animN = 0; this.animAcc = 0;
    if (this.disarmT > 0) {
      // Empty-handed: ducked, the hurt arm held, until the gun is back.
      if ((this.disarmT -= adt) <= 0) { this.disarmT = 0; this.rearm(); }
      else if (anim === 'aim' || anim === 'idle' || anim === 'cover') anim = 'crouch';
    }
    if (this.couple) {
      // Hand in hand (the side the other walks on says which hand: armL
      // is the one towards a partner on the follower's side +1).
      const q = this.couple, F = q.leader === this ? q : this.leader === q ? this : null;
      const on = F && F.coupleHold && F.state === 'follow' && !q.removed && !q.dead && (anim === 'walk' || anim === 'idle');
      this.h.holdHand = on ? (this === F ? (F.side > 0 ? -1 : 1) : (F.side > 0 ? 1 : -1)) : 0;
    }
    this.h.animate(adt, this.vs, anim, anim === 'loot' ? this.lootU || 0 : anim === 'cue' ? this.cueK || 0 : anim === 'cuffed' ? this.kneelK ?? 1 : this.punchT > 0 ? 1 - this.punchT / 0.3 : 0);
    // People glance at the player when they are close.
    const pl = this.game.player;
    const dp = dist(this.x, this.z, pl.x, pl.z);
    let look = 0;
    if (dp < 7 && CALM.has(this.state) && this.state !== 'sit' && this.state !== 'kiss' || (this.state === 'sit' && dp < 5)) {
      look = clamp(wrapAngle(Math.atan2(pl.x - this.x, pl.z - this.z) - this.heading), -1.1, 1.1);
    }
    this.lookY = (this.lookY || 0) + (look - (this.lookY || 0)) * Math.min(1, adt * 4);
    this.h.head.rotation.y += this.lookY;
    this.h.lookY = this.lookY; // the avatar turns its head too (motion capture modes)
    this.sync();
  }

  // Pace and facing follow the wanted ones with some inertia; the body
  // leans into turns.
  gait(dt) {
    // Hurt but on their feet: a limp, and no more than a hobbling run.
    if (this.legT > 0) this.legT -= dt;
    const limp = !this.dead && !this.wounded && (this.health < 40 || this.legT > 0) && !this.inVehicle ? 0.85 : 0;
    this.h.limp = limp;
    let want = this.moved ? (limp ? Math.min(this.speed, 2.6) : this.speed) : 0;
    this.moved = false;
    let aMax = Infinity;
    const fr = this.game.frost;
    const cam = this.game.camera.position;
    if (fr.on && !this.dead && !this.brain && !this.persistent && !this.hostage && !this.metroY && this.state !== 'sit' && Math.abs(this.x - cam.x) < 70 && Math.abs(this.z - cam.z) < 70) {
      // On ice (frost.js): short careful steps (a run only to get away),
      // the feet push and brake no harder than it holds, and a step may
      // still slip.
      const c = fr.careful(this); // (ice, deep snow)
      if (c < Infinity) {
        want = Math.min(want, this.state === 'flee' || this.state === 'dodge' ? c * 1.9 + 0.4 : c);
        aMax = this.ice.mu * 9.81;
      }
      const slip = fr.feet(this, this.vs, 0, dt);
      if (slip) this.slipOnIce(slip === 2);
      if (this.fly) return;
    }
    // In the wind (windPush.js): leaned into it, slower against it, a
    // stagger in a gust, down in a big one.
    const wp = this.game.windPush;
    if (wp && (wp.live || this.wlP || this.wlR) && !this.dead && !this.hostage) {
      want *= wp.walker(this, dt, want);
      if (this.fly) return;
    }
    const up = want > this.vs;
    const a = Math.min(aMax, up ? (want > 3 ? 7 : 4.5) : (this.vs > 3 ? 9 : 7));
    this.vs = up ? Math.min(want, this.vs + a * dt) : Math.max(want, this.vs - a * dt);
    const d = wrapAngle(this.heading - this.vh);
    const rate = this.vs > 3 ? 5 : 7.5;
    const step = clamp(d * 9 * dt, -rate * dt, rate * dt);
    // Seated, teleported, or a turn of more than a half-turn on the spot: snap.
    if (!this.gaitOn || this.state === 'sit' || Math.abs(d) > 3.05 && this.vs < 0.3) { this.vh = this.heading; this.gaitOn = true; }
    else this.vh = wrapAngle(this.vh + step);
    turnLean(this, dt, dt > 0 ? step / dt : 0, this.vs);
  }

  // A step slipped on ice: down on the back (and up again, carrying on),
  // or caught with arms out.
  slipOnIce(down) {
    const g = this.game, fx = Math.sin(this.vh ?? this.heading), fz = Math.cos(this.vh ?? this.heading), v = this.vs || 0;
    if (down) {
      this.releaseActivity && this.releaseActivity();
      this.fly = { vx: fx * v * 0.8, vz: fz * v * 0.8, vy: 0.15, spin: -(2.4 + 0.3 * v) };
      this.iceFell = true;
      if (g.speech && rand() < 0.7) g.speech.say(this, 'iceFall', { cd: 4 });
      g.audio.vocal && g.audio.vocal('hurt', this.outfit && this.outfit.female, this.x, this.z, 0.5, this);
    } else {
      this.h.flinch(-fx, -fz, 0.6, 'legs', this.vh ?? this.heading);
      this.vs *= 0.5;
      if (g.speech && rand() < 0.35) g.speech.say(this, 'iceSlip', { cd: 6 });
    }
  }

  // The player running into someone (player.collide): a stagger and a word;
  // at a sprint, a fair chance of knocking them flat; a few square up.
  bumpedBy(pl, sp, nx, nz) {
    const g = this.game, S = g.speech;
    if (g.time - (this.bumpAt ?? -9) < 1.2) return null;
    this.bumpAt = g.time;
    if (this.ally) { if (g.partner) g.partner.say('joBump', false, 12); return false; }
    if (this.cop || this.persistent || this.hostage || this.brain) {
      if (S) S.say(this, 'bump', { cd: 4 });
      return false;
    }
    const female = !!(this.outfit && this.outfit.female);
    this.releaseActivity && this.releaseActivity();
    if (sp > 5.2 && rand() < (female ? 0.5 : 0.38)) {
      this.fly = { vx: nx * rand.range(2.2, 3), vz: nz * rand.range(2.2, 3), vy: 0.35, spin: rand.range(1.2, 2) };
      this.state = 'flee'; this.threat = { x: pl.x, z: pl.z }; this.timer = rand.range(3, 5);
      if (S) S.say(this, 'bumpDown', { cd: 3, force: true });
      return true;
    }
    const k = Math.min(1, sp / 6);
    this.h.flinch(nx, nz, 0.4 + 0.5 * k, 'chest', this.vh ?? this.heading);
    this.shove = { x: nx * (0.7 + 1.4 * k), z: nz * (0.7 + 1.4 * k) };
    if (sp > 4.5 && !female && this.bold && this.health > 40 && !g.interior && rand() < 0.18) {
      // Shoved by a man running: he squares up.
      this.brain = rageBrain; this.rageT = 0; this.rageCd = 1.2;
      if (S) S.say(this, 'rage', { cd: 3, force: true });
      return false;
    }
    if (this.state !== 'sit') { this.state = 'watch'; this.timer = 2; this.faceP = pl; this.speed = 0; }
    if (S) S.say(this, 'bump', { cd: 4, force: true });
    return false;
  }

  // Reactions to the player: bumps, near misses, greetings, the weather.
  react(dt) {
    const g = this.game, pl = g.player, sp = g.speech;
    if (!sp || !CALM.has(this.state)) return;
    const d = dist(this.x, this.z, pl.x, pl.z);
    if (d > 25) return;
    const v = pl.vehicle;
    if (v) {
      // A car brushing past fast: jump aside.
      if (v.speed > 8 && this.state !== 'sit' && this.state !== 'dodge') {
        const dv = dist(this.x, this.z, v.x, v.z);
        if (dv < v.halfL + 2 && dv > v.halfW) {
          const side = Math.sign((this.x - v.x) * Math.cos(v.heading) - (this.z - v.z) * Math.sin(v.heading)) || 1;
          this.releaseActivity();
          this.state = 'dodge'; this.timer = 0.7;
          this.heading = v.heading + side * Math.PI / 2;
          sp.say(this, 'nearMiss', { cd: 4 });
        }
      }
      return;
    }
    // A weapon out in the street: those close by notice it and back off,
    // the nearest one keeps an eye on it while hurrying away.
    if (pl.weapon !== 'fists' && !pl.dead && !this.persistent && d < 9 && this.state !== 'sit' && !g.interior && !pl.hidden) {
      this.gunT = (this.gunT || 0) + dt * (1.3 - d / 9);
      if (this.gunT > 0.6) {
        this.gunT = 0;
        if (rand() < 0.55) {
          this.releaseActivity();
          this.state = 'flee'; this.threat = { x: pl.x, z: pl.z }; this.timer = rand.range(4, 8);
          sp.say(this, 'gunSeen', { cd: 6 });
          return;
        }
      }
    } else this.gunT = 0;
    // Standing close to someone for a moment: they greet you.
    if (d < 2.6 && pl.speed < 0.3) {
      this.nearT = (this.nearT || 0) + dt;
      if (this.nearT > 1.4) { sp.say(this, g.sky.night > 0.5 ? 'greetNight' : 'greetDay', { cd: 30 }); this.nearT = -20; }
    } else this.nearT = 0;
    if (WEATHER.rain > 0.5 && d < 12 && !(this.h.umbrella && this.h.umbrella.visible) && rand() < dt * 0.02) sp.say(this, 'rain', { cd: 40 });
  }

  // Leave a bench or a conversation cleanly.
  // Someone lying in the street (shot, run over, fallen): a passer-by who
  // sees it runs over, phones the SAMU, then kneels by them until the
  // ambulance comes; a few others stop to look or film; a few hurry away.
  bodyCheck(dt) {
    const g = this.game;
    this.bodyT = (this.bodyT ?? rand() * 0.6) - dt;
    if (this.bodyT > 0) return false;
    this.bodyT = 0.6;
    const R = g.rescue;
    if (!R || !R.calls.length || g.interior || this.followers || this.leader) return false;
    for (const b of R.calls) {
      if (b.removed || !(b.dead || b.wounded) || b.medic) continue;
      const d = dist(this.x, this.z, b.x, b.z);
      if (d > 16 || d < 0.6) continue;
      if (R.unit && R.unit.body === b && R.unit.phase === 'care') continue; // (the medics have it)
      if (!g.grid.lineOfSight(this.x, this.z, b.x, b.z)) continue;
      // (not with gunfire about)
      if (g.police.wanted >= 2 && dist(g.player.x, g.player.z, b.x, b.z) < 30) return false;
      const h = b.helper;
      const busy = h && !h.removed && !h.dead && h.aidOf === b && (h.state === 'toBody' || h.state === 'aid');
      if (!busy && rand() < (this.bold ? 0.85 : 0.55)) {
        this.releaseActivity();
        b.helper = this; this.aidOf = b;
        this.state = 'toBody'; this.timer = 25;
        if (g.speech) g.speech.say(this, 'bodyFound', { cd: 3, force: true });
        return true;
      }
      if ((b.gawk || 0) < 3 && rand() < 0.6) {
        b.gawk = (b.gawk || 0) + 1;
        this.releaseActivity();
        if (rand() < 0.25 && !this.bold) {
          this.state = 'flee'; this.threat = { x: b.x, z: b.z }; this.timer = 5;
        } else {
          this.state = 'film'; this.filmAt = { x: b.x, z: b.z }; this.ring = null; this.timer = rand.range(8, 16);
        }
        return true;
      }
      return false;
    }
    return false;
  }

  // Notes lying on the pavement: someone nearby hurries over and pockets
  // them, unless the player is standing right there.
  cashCheck(dt) {
    const g = this.game, P = g.pickups;
    this.cashT2 = (this.cashT2 ?? rand()) - dt;
    if (this.cashT2 > 0) return false;
    this.cashT2 = 1;
    if (!P || g.interior || this.followers || this.leader) return false;
    const pl = g.player;
    for (const it of P.items) {
      if (it.kind !== 'cash' || !it.active) continue;
      const d = dist(this.x, this.z, it.x, it.z);
      if (d > 12 || dist(pl.x, pl.z, it.x, it.z) < 3) continue;
      const q = it.grabber;
      if (q && !q.removed && !q.dead && q.state === 'grab' && q.grabIt === it) continue;
      if (rand() > (this.bold ? 0.6 : 0.3) || !g.grid.lineOfSight(this.x, this.z, it.x, it.z)) continue;
      this.releaseActivity();
      this.state = 'grab'; this.grabIt = it; it.grabber = this; this.timer = 12; this.pickT = 0;
      if (g.speech) g.speech.say(this, 'cashSeen', { cd: 4 });
      return true;
    }
    return false;
  }

  grabUpdate(dt) {
    const g = this.game, it = this.grabIt, pl = g.player;
    if (!it || !it.active || it.grabber !== this || this.timer <= 0) { this.grabIt = null; this.state = 'wander'; this.timer = rand.range(2, 5); return; }
    const d = dist(this.x, this.z, it.x, it.z);
    if (d > 0.45 && !this.pickT) {
      this.speed = 2.7; this.anim = 'walk';
      this.heading = dampAngle(this.heading, this.steerFree(Math.atan2(it.x - this.x, it.z - this.z), true, 1), 9, dt);
      if (!this.move(dt, true)) this.heading = this.steerFree(this.heading + 0.8, true);
      return;
    }
    // Down to pick it up, then off, quickly.
    this.speed = 0; this.anim = 'pick';
    this.pickT += dt;
    if (this.pickT > 0.8) {
      g.pickups.remove(it);
      this.grabIt = null; this.pickT = 0;
      if (g.speech) g.speech.say(this, 'cashGot', { cd: 4 });
      this.state = 'flee'; this.threat = { x: pl.x, z: pl.z }; this.timer = rand.range(4, 7);
    }
  }

  aidUpdate(dt) {
    const g = this.game, b = this.aidOf, R = g.rescue;
    const gone = !b || b.removed || !(b.dead || b.wounded) || b.helper !== this;
    const medics = R && R.unit && R.unit.body === b && R.unit.medics.some((m) => dist(m.x, m.z, b.x, b.z) < 4);
    if (gone || medics || this.timer <= 0) {
      // (the professionals take over, or it is over: step back)
      if (b && b.helper === this) b.helper = null;
      this.aidOf = null;
      this.state = 'wander'; this.timer = rand.range(4, 9);
      if (b && !b.removed) this.heading = Math.atan2(this.x - b.x, this.z - b.z);
      return;
    }
    // (beside the body's chest, kneeling side on)
    const bx = b.x, bz = b.z;
    if (this.state === 'toBody') {
      this.speed = 3.1; this.anim = 'walk';
      const dd = dist(this.x, this.z, bx, bz);
      if (dd < 0.95) { this.state = 'aid'; this.aidT = 0; this.timer = 70; return; }
      // (straight out into the road if that is where they lie)
      this.heading = dampAngle(this.heading, this.steerFree(Math.atan2(bx - this.x, bz - this.z), true, 1), 9, dt);
      if (!this.move(dt, true)) this.heading = this.steerFree(this.heading + 0.8, true);
      return;
    }
    this.speed = 0;
    this.aidT += dt;
    this.heading = dampAngle(this.heading, Math.atan2(bx - this.x, bz - this.z), 6, dt);
    if (this.aidT < 6) {
      // On the phone to the 15.
      this.anim = 'phone';
      if (this.aidT - dt < 0.6 && this.aidT >= 0.6 && g.speech) g.speech.say(this, 'samu', { cd: 2, force: true });
      if (this.aidT >= 5.5) b.called = true;
    } else {
      this.anim = 'kneel';
      if (g.speech && rand() < dt * 0.12) g.speech.say(this, 'bodyAid', { cd: 7 });
    }
  }

  dropBag() {
    const C = this.h.carry, i = C.findIndex((c) => c.slot === 'handL');
    if (i < 0 || rand() < 0.3) return;
    const c = C[i], m = c.mesh;
    C.splice(i, 1);
    // (let go running: it flies on with her speed and tumbles, belongings.js)
    const B = this.game.belongings, hx = Math.sin(this.heading), hz = Math.cos(this.heading), sp = this.speed || 0;
    const turn = rand() * Math.PI * 2; // (drawn either way: the game's seeded draws stay in step)
    if (B && B.throwMesh(m, 'paperbag', _dropV.set(hx * sp * 0.8, 0.6, hz * sp * 0.8), _dropW.set(hz * 4, 0, -hx * 4), this)) { m.removeFromParent(); return; }
    m.updateWorldMatrix(true, false);
    const x = m.matrixWorld.elements[12], z = m.matrixWorld.elements[14];
    this.game.scene.add(m);
    // (on its side on the ground, where the hand was)
    m.position.set(x, (this.y || 0) + 0.056, z);
    m.rotation.set(0, turn, Math.PI / 2);
    m.scale.setScalar(1);
    m.visible = true;
    this.game.peds.dropped.push({ m, t: this.game.time });
  }

  // Walking with a coffee: a sip every 9 s or so; the empty cup goes in a
  // bin (or on the pavement).
  sip(dt) {
    const c = this.cup;
    c.t += dt; c.left -= dt;
    const ph = c.t % 9, k = ph < 0.45 ? ph / 0.45 : ph < 1.3 ? 1 : ph < 1.75 ? 1 - (ph - 1.3) / 0.45 : 0;
    this.h.sipK = k * k * (3 - 2 * k);
    this.anim = 'cup';
    if (c.left <= 0 && k === 0) { if (rand() < 0.2) this.dropCup(); else this.cup = null; }
  }

  dropCup() {
    const m0 = this.h.cupMesh;
    this.cup = null;
    if (!m0 || !m0.visible) return;
    // (a body of the engine when it is there: it flies with the hand, rolls)
    const B = this.game.belongings, f = this.fly, hx = Math.sin(this.heading), hz = Math.cos(this.heading), sp = this.speed || 0;
    const turn = rand() * Math.PI * 2; // (drawn either way: the game's seeded draws stay in step)
    if (B) {
      _dropV.set(f ? f.vx * 0.8 : hx * sp, f ? Math.max(0.5, (f.vy || 0) * 0.6) : 0.4, f ? f.vz * 0.8 : hz * sp);
      if (B.throwMesh(m0, 'cup', _dropV, _dropW.set(hz * 6, 1, -hx * 6), this)) { m0.visible = false; return; }
    }
    m0.updateWorldMatrix(true, false);
    const x = m0.matrixWorld.elements[12], z = m0.matrixWorld.elements[14];
    const m = new THREE.Mesh(m0.geometry, m0.material);
    m.userData.shared = true;
    m.castShadow = true;
    m.position.set(x, (this.y || 0) + 0.04, z);
    m.rotation.set(0, turn, Math.PI / 2);
    this.game.scene.add(m);
    this.game.peds.dropped.push({ m, t: this.game.time });
    m0.visible = false;
  }

  // Off down the nearest metro entrance (world.metroWells): a lane of the
  // stairs or an escalator.
  goMetro(p) {
    const ln = p.lanes.length ? p.lanes[Math.floor(rand() * p.lanes.length)] : null;
    const esc = !!(ln && ln.esc);
    const x = ln ? (ln.x0 + ln.x1) / 2 + rand.range(-0.15, 0.15) : (p.x0 + p.x1) / 2;
    this.releaseActivity();
    this.well = { p, x, esc, end: Math.max(7.5, 0.7 + 7.36) + 2.5 };
    this.state = 'toMetro'; this.timer = 25;
  }

  // Drunk on the way home: the course wanders, the pace comes and goes, a
  // stumble now and then (sometimes all the way down), a song or a hiccup.
  // True when this frame is taken (down on the ground).
  reel(dt) {
    const D = this.drunk, g = this.game, k = D.k, t = g.time;
    this.heading += (Math.sin(t * 0.83 + this.h.drunkPh) * 0.9 + Math.sin(t * 2.1 + this.h.drunkPh * 2) * 0.5) * k * dt;
    this.speed *= 0.75 + 0.3 * Math.sin(t * 1.27 + this.h.drunkPh);
    D.stumbleT -= dt;
    if (D.stumbleT <= 0) {
      D.stumbleT = rand.range(6, 16) / k;
      const side = rand() < 0.5 ? -1 : 1, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const sx = fz * side, sz = -fx * side;
      if (rand() < 0.12 * k) {
        // Over he goes (and gets up again, by himself).
        this.fly = { vx: fx * 1.4 + sx * 0.8, vz: fz * 1.4 + sz * 0.8, vy: 0.2, spin: rand.range(0.6, 1.1) };
        D.fell = true;
        if (g.speech && rand() < 0.6) g.speech.say(this, 'drunkFall', { cd: 4 });
        return true;
      }
      this.h.flinch(fx * 0.5 + sx, fz * 0.5 + sz, 0.6, 'legs', this.vh ?? this.heading);
      this.shove = { x: sx * 1.3 + fx * 0.6, z: sz * 1.3 + fz * 0.6 };
    }
    D.singT -= dt;
    if (D.singT <= 0) {
      D.singT = rand.range(7, 18);
      const pl = g.player;
      if (Math.abs(pl.x - this.x) + Math.abs(pl.z - this.z) < 35 && g.speech) {
        if (rand() < 0.35) g.audio.tone(rand.range(220, 300), 0.07, 0.05, 'sine');
        else g.speech.say(this, 'drunk', { cd: 6 });
      }
    }
    return false;
  }

  releaseActivity() {
    if (this.bench) { this.bench.seats[this.benchSlot] = null; this.bench = null; }
    if (this.partner) { const q = this.partner; this.partner = null; if (q.partner === this) q.partner = null; }
    if (this.atm) { if (this.state === 'atm') this.cashT = 90; if (this.atm.user === this) this.atm.user = null; this.atm = null; }
    if (this.aidOf) { if (this.aidOf.helper === this) this.aidOf.helper = null; this.aidOf = null; }
    if (this.dryAt) { if (this.dryAt.user === this) this.dryAt.user = null; this.dryAt = null; }
  }

  // Free-time choices while strolling: sit on a bench, chat with someone,
  // look at a shop window, take a call.
  pickActivity() {
    const g = this.game, r = rand();
    if (this.jogger || this.pram || this.suitcase || WEATHER.rain > 0.3) return false;
    // Near a sight (Louis XIV, the big wheel, the Jacobins fountain): a
    // photo of it, or a selfie with it behind.
    const S = g.world.sights;
    if (S && r > 0.62 && r < 0.8 && !this.followers) {
      for (const sg of S) {
        const d = dist(sg.x, sg.z, this.x, this.z);
        if (d > sg.r || d < sg.min || !g.grid.lineOfSight(this.x, this.z, sg.x, sg.z)) continue;
        this.state = 'film'; this.filmAt = { x: sg.x, z: sg.z }; this.ring = null;
        this.selfie = rand() < 0.45; this.timer = rand.range(4, 9);
        return true;
      }
    }
    const mates = this.followers ? this.followers.filter((f) => f.leader === this && f.state === 'follow' && !f.removed && dist(f.x, f.z, this.x, this.z) < 3) : [];
    if (this.couple && mates[0] === this.couple && r < 0.32 && !g.grid.isRoad(this.x, this.z) && dist(this.x, this.z, this.couple.x, this.couple.z) < 1 && !this.outfit.shopping && !this.couple.outfit.shopping) {
      // A couple stops for a kiss (or just walks on).
      if (r > 0.12) return false;
      const q = this.couple, t = rand.range(2.6, 3.8);
      this.state = q.state = 'kiss'; this.timer = t; q.timer = t;
      this.partner = q; q.partner = this;
      return true;
    }
    if (mates.length && r < 0.32) {
      // A group stops to talk among themselves.
      if (r < 0.22) return false;
      const q = mates[0], t = rand.range(6, 15);
      this.state = q.state = 'chat'; this.timer = t; q.timer = t + 0.5;
      this.partner = q; q.partner = this; this.chatT = rand.range(0.5, 2); q.chatT = this.chatT + 1.8;
      return true;
    }
    if (r < 0.16) {
      const b = this.findBench();
      if (b) { this.state = 'toBench'; this.timer = 25; return true; }
    } else if (r < 0.32) {
      const q = g.peds.list.find((o) => o !== this && !o.cop && !o.jogger && !o.persistent && !o.inVehicle && o.state === 'wander' && dist(o.x, o.z, this.x, this.z) < 9);
      if (q) {
        const t = rand.range(9, 22);
        this.state = q.state = 'chat'; this.timer = t; q.timer = t + 0.5;
        this.partner = q; q.partner = this; this.chatT = rand.range(0.5, 2); q.chatT = this.chatT + 1.8;
        // Friends meeting in the street: la bise (between two men, more
        // often a handshake) once they are face to face.
        const men = !(this.outfit && this.outfit.female) && !(q.outfit && q.outfit.female);
        this.greetK = q.greetK = rand() < (men ? 0.25 : 0.8) ? 'bise' : 'shake';
        this.greetT = q.greetT = -1;
        return true;
      }
    } else if (r < 0.42) {
      const db = g.grid.distB(this.x, this.z);
      if (db < 3.5) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          if (g.grid.type(this.x + Math.sin(a) * (db + 0.7), this.z + Math.cos(a) * (db + 0.7)) === T.BUILD) {
            this.heading = a; this.state = 'window'; this.timer = rand.range(4, 11);
            return true;
          }
        }
      }
    } else if (r < 0.46 && WEATHER.rain < 0.05 && !this.followers) {
      // A cigarette break, back to a wall.
      const db = g.grid.distB(this.x, this.z);
      if (db < 3) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          if (g.grid.type(this.x + Math.sin(a) * (db + 0.7), this.z + Math.cos(a) * (db + 0.7)) === T.BUILD) {
            this.heading = a + Math.PI; this.state = 'smoke'; this.timer = rand.range(18, 40); this.smokeT = rand.range(0, 5);
            return true;
          }
        }
      }
    } else if (r < 0.57 && !this.followers && !this.leader) {
      // Cash from a machine: the nearest free one within 30 m.
      let best = null, bd = 30;
      for (const a of g.world.atms || []) {
        const d = dist(this.x, this.z, a.x, a.z);
        if (d >= bd || a.out || (a.user && !a.user.removed && (a.user.state === 'toAtm' || a.user.state === 'atm'))) continue;
        best = a; bd = d;
      }
      if (best) { best.user = this; this.atm = best; this.state = 'toAtm'; this.timer = 40; return true; }
    } else if (r < 0.5) {
      this.state = 'call'; this.timer = rand.range(8, 20);
      if (dist(this.x, this.z, g.player.x, g.player.z) < 15) g.speech.say(this, 'phone', { cd: 20 });
      return true;
    }
    return false;
  }

  // A crossing a few metres away: walk to its curb and wait there.
  tryCross() {
    const g = this.game;
    if (g.interior) return false;
    for (const c of crossingsNear(g, this.x, this.z)) {
      for (const [sx, sz, ex, ez] of [[c.ax, c.az, c.bx, c.bz], [c.bx, c.bz, c.ax, c.az]]) {
        if (dist(this.x, this.z, sx, sz) > 7) continue;
        if (rand() > 0.6) return false;
        // Spread over the width of the zebra.
        const l = Math.hypot(ex - sx, ez - sz) || 1, o = rand.range(-1.3, 1.3);
        const ox = (ez - sz) / l * o, oz = -(ex - sx) / l * o;
        this.xing = { i: c.i, w: c.w, sx: sx + ox, sz: sz + oz, ex: ex + ox, ez: ez + oz };
        this.state = 'toCross'; this.timer = 12;
        return true;
      }
    }
    return false;
  }

  // Across the road away from any zebra, when nothing is coming: straight
  // over, the shortest way, at a brisk pace (Lyon walks on red too).
  tryJaywalk() {
    const g = this.game, grid = g.grid;
    if (g.interior || g.police.wanted >= 3) return false;
    let best = null;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
      let s0 = -1;
      for (let s = 0.5; s <= 2.5; s += 0.5) if (grid.type(this.x + dx * s, this.z + dz * s) === T.ROAD) { s0 = s; break; }
      if (s0 < 0) continue;
      let s1 = -1;
      for (let s = s0; s <= s0 + 16; s += 0.4) {
        const t = grid.type(this.x + dx * s, this.z + dz * s);
        if (t === T.ROAD) continue;
        if (t === T.OPEN || t === T.PLAZA) s1 = s;
        break;
      }
      if (s1 < 0 || s1 - s0 < 3.5) continue;
      if (!best || s1 - s0 < best.w) best = { w: s1 - s0, sx: this.x, sz: this.z, ex: this.x + dx * (s1 + 0.8), ez: this.z + dz * (s1 + 0.8) };
    }
    if (!best || best.w > 13) return false;
    // Not next to a zebra (that is what it is for).
    for (const c of crossingsNear(g, this.x, this.z)) if (dist(this.x, this.z, (c.ax + c.bx) / 2, (c.az + c.bz) / 2) < 14) return false;
    if (!this.roadClear(best.sx, best.sz, best.ex, best.ez)) return false;
    this.xing = { jay: true, i: -1, w: best.w, sx: best.sx, sz: best.sz, ex: best.ex, ez: best.ez };
    this.state = 'crossing'; this.timer = 20;
    return true;
  }

  // Nothing moving towards that line across the road that would get there
  // before the walker is over.
  roadClear(sx, sz, ex, ez) {
    const g = this.game, mx = (sx + ex) / 2, mz = (sz + ez) / 2;
    const over = Math.hypot(ex - sx, ez - sz) / 1.9 + 1.5;
    for (const v of g.vehicles) {
      if (v.boat || Math.abs(v.x - mx) > 70 || Math.abs(v.z - mz) > 70) continue;
      const d = dist(v.x, v.z, mx, mz);
      if (d < 7) return false; // parked across it, or right there
      if (v.speed < 1) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const along = (mx - v.x) * fx + (mz - v.z) * fz;
      if (along < -3) continue;
      if (Math.abs((mx - v.x) * fz - (mz - v.z) * fx) > 10) continue;
      if (along < 8 + v.speed * over) return false;
    }
    return true;
  }

  findBench() {
    const list = this.game.world.benches || [];
    let best = null, bd = 30;
    for (const b of list) {
      if (b.closed) continue; // a terrace taken in (world/terraces.js)
      const d = dist(b.x, b.z, this.x, this.z);
      if (d > bd) continue;
      if (!b.seats) b.seats = [null, null];
      const slot = b.seats[0] ? (b.seats[1] ? -1 : 1) : 0;
      if (slot < 0) continue;
      best = { b, slot }; bd = d;
    }
    if (!best) return null;
    const { b, slot } = best;
    b.seats[slot] = this;
    this.bench = b; this.benchSlot = slot;
    if (b.slots) {
      // A café table: its chair, and the spot beside it to get up to.
      const s = b.slots[slot];
      this.seatX = s.x; this.seatZ = s.z; this.seatH = s.h;
      this.seatAX = s.ax; this.seatAZ = s.az;
      return b;
    }
    const ry = b.ry || 0, ox = slot ? 0.45 : -0.45;
    this.seatX = b.x + ox * Math.cos(ry) - 0.02 * Math.sin(ry);
    this.seatZ = b.z - ox * Math.sin(ry) - 0.02 * Math.cos(ry);
    this.seatH = ry;
    this.seatAX = this.seatX + Math.sin(ry) * 0.7; this.seatAZ = this.seatZ + Math.cos(ry) * 0.7;
    return b;
  }

  // Where a stroller heads: along the sidewalk at their own distance from
  // the walls (round the corners with it), or across a square towards a
  // point on the far side, instead of wandering at random.
  steerCourse(dt) {
    const g = this.game.grid;
    this.courseT = (this.courseT || 0) - dt;
    if (this.courseT <= 0) {
      this.courseT = rand.range(0.35, 0.6);
      this.wantH = null;
      const t = g.type(this.x, this.z);
      if (t === T.PLAZA) {
        const G = this.goal;
        // At a work of the Fête des Lumières: stop and look a while.
        if (G && G.look && dist(G.x, G.z, this.x, this.z) < 2.5 && this.state === 'wander') {
          this.goal = null;
          this.state = 'watch';
          this.timer = rand.range(6, 22);
          this.heading = Math.atan2(G.look.x - this.x, G.look.z - this.z);
          return;
        }
        if (!G || dist(G.x, G.z, this.x, this.z) < 3) {
          this.goal = null;
          // The evenings of the festival: most head for its works.
          const fete = this.game.world.bellecour && this.game.world.bellecour.fete;
          if (fete && fete.open && rand() < 0.6) this.goal = fete.spot(rand);
          for (let k = 0; k < 6 && !this.goal; k++) {
            const a = this.heading + rand.range(-1.2, 1.2), r = rand.range(25, 70);
            const x = this.x + Math.sin(a) * r, z = this.z + Math.cos(a) * r;
            if (g.type(x, z) === T.PLAZA) { this.goal = { x, z }; break; }
          }
        }
        if (this.goal) this.wantH = Math.atan2(this.goal.x - this.x, this.goal.z - this.z);
      } else if (t === T.ROAD && this.game.peds.carFree(this.x, this.z)) {
        // A car-free festival evening: along the carriageway, anywhere
        // across it, drifting from one side to the other.
        this.goal = null;
        const gx = g.distE(this.x + 1.5, this.z) - g.distE(this.x - 1.5, this.z);
        const gz = g.distE(this.x, this.z + 1.5) - g.distE(this.x, this.z - 1.5);
        const l = Math.hypot(gx, gz);
        if (l > 0.3) {
          let tx = -gz / l, tz = gx / l;
          if (tx * Math.sin(this.heading) + tz * Math.cos(this.heading) < 0) { tx = -tx; tz = -tz; }
          if (this.drift === undefined) this.drift = rand.range(-0.22, 0.22);
          this.wantH = Math.atan2(tx, tz) + this.drift;
        }
      } else if (t === T.OPEN) {
        this.goal = null;
        const d0 = g.distB(this.x, this.z);
        if (d0 < 9) {
          const gx = g.distB(this.x + 1.5, this.z) - g.distB(this.x - 1.5, this.z);
          const gz = g.distB(this.x, this.z + 1.5) - g.distB(this.x, this.z - 1.5);
          const l = Math.hypot(gx, gz);
          if (l > 0.5) {
            const nx = gx / l, nz = gz / l; // away from the wall
            let tx = -nz, tz = nx;
            if (tx * Math.sin(this.heading) + tz * Math.cos(this.heading) < 0) { tx = -tx; tz = -tz; }
            // Their own lane, kept inside the sidewalk.
            if (this.lane === undefined) this.lane = rand.range(0.8, 2.6);
            const w = d0 + g.rayDistance(this.x, this.z, nx, nz, 6, 0.5, (q) => q === T.ROAD || Grid.blocks(q));
            const lane = Math.min(this.lane, Math.max(0.6, w - 0.7));
            const k = clamp((lane - d0) * 0.6, -0.8, 0.8);
            this.wantH = Math.atan2(tx + nx * k, tz + nz * k);
          }
        }
      }
    }
    if (this.wantH != null) this.heading = dampAngle(this.heading, this.wantH, 3, dt);
  }

  // Walking with friends: shoulder to shoulder with the one who leads, one
  // step behind where the sidewalk is too narrow; stopping when they stop.
  followUpdate(dt) {
    const g = this.game, L = this.leader;
    if (!L || L.removed || L.dead || L.inVehicle || !CALM.has(L.state) || dist(L.x, L.z, this.x, this.z) > 15) {
      this.leader = null; this.state = 'wander'; this.timer = rand.range(2, 6);
      return;
    }
    if (L.state === 'board' && L.bus) { this.state = 'board'; this.bus = L.bus; this.door = L.door; this.timer = 12; return; }
    const fx = Math.sin(L.heading), fz = Math.cos(L.heading);
    const road = L.state === 'toCross' || L.state === 'waitCross' || L.state === 'crossing' || L.state === 'board' ||
      g.grid.type(L.x, L.z) === T.ROAD || g.grid.type(this.x, this.z) === T.ROAD;
    const gap = this.gap || 0.72;
    let tx = L.x + fz * this.side * gap - fx * this.back, tz = L.z - fx * this.side * gap - fz * this.back;
    const tt = g.grid.type(tx, tz);
    let file = false;
    if (Grid.blocks(tt) || (!road && tt === T.ROAD)) { tx = L.x - fx * (0.95 + this.back); tz = L.z - fz * (0.95 + this.back); file = true; }
    // A couple hand in hand while side by side (not in single file, not
    // under an umbrella or with a coffee on the way, not let go of).
    if (this.couple === L) {
      const lat = (this.x - L.x) * fz - (this.z - L.z) * fx;
      const umb = (q) => q.h.umbrella && q.h.umbrella.visible;
      this.coupleHold = !file && !(this.splitT > g.time) && Math.abs(lat) > 0.4 && Math.abs(lat) < 0.85 &&
        Math.abs((this.x - L.x) * fx + (this.z - L.z) * fz) < 0.45 && !umb(this) && !umb(L) &&
        !L.cup && !this.cup && !L.outfit.shopping && (L.state === 'wander' || L.state === 'idle' || L.state === 'waitCross' || L.state === 'crossing' || L.state === 'toCross');
    }
    const dx = tx - this.x, dz = tz - this.z, d = Math.hypot(dx, dz);
    const ls = L.speed || 0;
    this.anim = 'walk';
    if (ls > 0.15 && d < 2.5) {
      // Walking together: the leader's pace, closing the gap.
      const along = dx * fx + dz * fz, lat = dx * fz - dz * fx;
      this.speed = clamp(ls + along * 1.2, 0.2, ls + 1);
      this.heading = dampAngle(this.heading, L.heading + clamp(lat * 0.9, -0.5, 0.5), 6, dt);
    } else if (d > 0.25) {
      this.speed = clamp(d * 1.5, 0.5, d > 5 ? 3 : 1.6);
      this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 8, dt);
    } else {
      // Standing by: facing who the leader talks to, or the same way.
      this.speed = 0; this.anim = 'idle';
      const q = L.state === 'chat' ? L.partner : null;
      const face = q && q !== this ? Math.atan2(q.x - this.x, q.z - this.z) : L.heading;
      this.heading = dampAngle(this.heading, face, 4, dt);
      return;
    }
    if (!this.move(dt, road)) this.heading = this.steerFree(this.heading, road);
    if (this.speed > 2.2) this.anim = 'run';
  }

  civilianUpdate(dt) {
    const g = this.game;
    this.timer -= dt;
    if (this.cashT > 0) this.cashT -= dt;
    this.anim = 'walk';
    switch (this.state) {
      case 'wander': {
        this.speed = this.walkSpeed || (this.walkSpeed = rand.range(1.1, 1.6));
        if (WEATHER.rain > 0.2 && !(this.h.umbrella && this.h.umbrella.visible)) this.speed *= 1 + 0.5 * WEATHER.rain;
        if (this.jogger) this.speed = 3.4;
        else if (this.cup) this.sip(dt);
        if (this.drunk && this.reel(dt)) break;
        // Back with their friends after a fright.
        const L = this.leader;
        if (L && !L.removed && !L.dead && CALM.has(L.state) && dist(L.x, L.z, this.x, this.z) < 10) { this.state = 'follow'; break; }
        if (!this.jogger && this.bodyCheck(dt)) break;
        if (this.cashCheck(dt)) break;
        // A downpour without an umbrella: run for cover.
        if (WEATHER.rain > 0.45 && !g.interior && !this.leader && !(this.h.umbrella && this.h.umbrella.visible)) {
          this.dryT = (this.dryT ?? rand() * 2) - dt;
          if (this.dryT <= 0) {
            this.dryT = rand.range(1.5, 3);
            const s = g.peds.shelterSpots(this.x, this.z);
            if (s) { this.releaseActivity(); s.user = this; this.dryAt = s; this.state = 'toShelter'; this.timer = 15; break; }
          }
        }
        if (this.timer <= 0 && this.pickActivity()) break;
        if (this.timer <= 0) {
          this.timer = rand.range(3, 9);
          if (this.wantH == null) this.heading += rand.range(-1, 1);
          else if (rand() < 0.06) { this.heading += Math.PI; this.courseT = 0; } // forgot something
        }
        // Left on the carriageway (pushed, startled while crossing): back to
        // the nearest sidewalk. (Not on the car-free festival evenings.)
        const free = g.peds.carFree(this.x, this.z);
        if (!free && g.grid.type(this.x, this.z) === T.ROAD) {
          this.offT = (this.offT || 0) - dt;
          if (this.offT <= 0) {
            this.offT = 1;
            const p = g.grid.findNearest(this.x, this.z, (t) => t === T.OPEN || t === T.PLAZA, 14);
            if (p) this.heading = Math.atan2(p.x - this.x, p.z - this.z);
          }
          if (!this.move(dt, true)) this.heading = this.steerFree(this.heading, true);
          break;
        }
        // Near a crossing: wait for the lights and go over.
        this.xingT = (this.xingT ?? rand.range(0, 3)) - dt;
        if (this.xingT <= 0 && !this.jogger && !free) {
          this.xingT = rand.range(2, 4);
          if (this.tryCross()) break;
        }
        this.jayT = (this.jayT ?? rand.range(5, 30)) - dt;
        if (this.jayT <= 0 && !this.jogger && !free && !this.leader && !(this.followers && this.followers.length)) {
          this.jayT = rand.range(4, 9);
          if (rand() < (this.bold ? 0.35 : 0.1) && this.tryJaywalk()) break;
        }
        // Home, or an errand: a door close by, and in they go.
        this.doorCd = (this.doorCd ?? rand.range(5, 15)) - dt;
        if (this.doorCd <= 0 && !this.jogger && !this.persistent && !this.leader && !(this.followers && this.followers.length)) {
          this.doorCd = rand.range(6, 14);
          // (a metro entrance close by: down the stairs)
          const mw = rand() < 0.4 ? g.peds.metroNear(this.x, this.z, 22) : null;
          if (mw) { this.goMetro(mw); break; }
          if (rand() < 0.25) {
            const pl = g.player;
            let best = null, bd = 7;
            for (const d of g.peds.doorsNear(pl.x, pl.z)) { const dd = dist(d.x, d.z, this.x, this.z); if (dd < bd) { bd = dd; best = d; } }
            if (best) { this.state = 'enter'; this.door = best; this.timer = 15; break; }
          }
        }
        this.steerCourse(dt);
        if (!this.move(dt, free)) this.heading = this.steerFree(this.heading + rand.range(-0.5, 0.5), free);
        if (this.jogger) this.anim = 'run';
        // Avoid the player a little.
        const dp = dist(this.x, this.z, g.player.x, g.player.z);
        if (dp < 1.2 && !g.player.vehicle) this.heading = Math.atan2(this.x - g.player.x, this.z - g.player.z);
        break;
      }
      case 'toMetro': {
        // To the top of the stairs.
        const W = this.well, T0 = W.p.at(W.x, -0.7);
        this.speed = this.walkSpeed || 1.3;
        const d = dist(this.x, this.z, T0.x, T0.z);
        this.heading = dampAngle(this.heading, Math.atan2(T0.x - this.x, T0.z - this.z), 6, dt);
        if (d < 0.45) { this.state = 'metroDown'; this.metroZ = -0.7; break; }
        if (this.timer <= 0) { this.well = null; this.state = 'wander'; this.timer = 3; break; }
        // (the last steps straight in: the well's own cells are blocked)
        if (d < 3) { const k = Math.min(1, (this.speed * dt) / d); this.x += (T0.x - this.x) * k; this.z += (T0.z - this.z) * k; this.moved = true; }
        else if (!this.move(dt, false)) this.heading = this.steerFree(this.heading, false);
        break;
      }
      case 'metroDown': case 'metroUp': {
        // On the stairs (walking) or the escalator (standing, carried).
        const W = this.well, up = this.state === 'metroUp';
        const sp = W.esc ? 0.55 : (this.walkSpeed || 1.3) * 0.7;
        this.metroZ += (up ? -sp : sp) * dt;
        const at = W.p.at(W.x, this.metroZ);
        this.x = at.x; this.z = at.z;
        this.heading = this.vh = W.p.r + (up ? Math.PI : 0);
        const zz = W.esc ? (this.metroZ - 0.7) / 7.36 : this.metroZ / 7.5;
        this.metroY = -4.25 * Math.max(0, Math.min(1, zz));
        this.speed = W.esc ? 0 : sp;
        this.moved = !W.esc;
        this.anim = W.esc ? 'idle' : 'walk';
        if (!up && this.metroZ > W.end) { this.remove(); return; }
        if (up && this.metroZ < -0.7) {
          this.metroY = 0; this.well = null;
          this.state = 'wander'; this.timer = rand.range(3, 8);
          this.heading += rand.range(-0.6, 0.6);
        }
        break;
      }
      case 'enter': {
        // Up to the door and through it (gone).
        const d = this.door;
        this.speed = this.walkSpeed || 1.3;
        const tx = d.x + d.nx * 0.15, tz = d.z + d.nz * 0.15, dd = dist(this.x, this.z, tx, tz);
        if (dd < 0.4 || this.timer <= 0) {
          if (dd < 1.5) { this.remove(); return; }
          this.state = 'wander'; this.door = null; break;
        }
        this.heading = dampAngle(this.heading, this.steerFree(Math.atan2(tx - this.x, tz - this.z), false, 1.2), 8, dt);
        if (!this.move(dt, false)) this.heading = this.steerFree(this.heading + 0.8, false);
        break;
      }
      case 'flee': {
        this.speed = 5.2;
        this.anim = 'run';
        // A building's door near by, not towards the danger: in they run.
        if (this.callAfter == null && !this.persistent && !this.brain && !this.cop && !this.leader && !this.partner && this.threat &&
          (this.refugeCd = (this.refugeCd ?? rand.range(0.2, 0.8)) - dt) <= 0) {
          this.refugeCd = 0.6;
          const d = rand() < 0.4 ? g.peds.refugeDoor(this) : null;
          if (d) {
            this.state = 'refuge'; this.door = d; this.timer = 8; this.refugeFrom = { x: this.threat.x, z: this.threat.z };
            if (g.speech && rand() < 0.5) g.speech.say(this, 'refuge', { cd: 4 });
            break;
          }
        }
        const away = Math.atan2(this.x - this.threat.x, this.z - this.threat.z);
        this.heading = dampAngle(this.heading, this.steerFree(away, true, 2), 8, dt);
        if (!this.move(dt, true)) this.heading = this.steerFree(this.heading + Math.PI / 2, true);
        if (this.callAfter != null && (this.callAfter -= dt) <= 0) {
          this.callAfter = null;
          this.state = 'phone'; this.timer = rand.range(7, 10);
          if (g.speech) g.speech.say(this, 'copCall', { cd: 2, force: true });
          if (dist(this.x, this.z, g.player.x, g.player.z) < 70) g.hud.toast('Un témoin appelle la police');
          break;
        }
        if (this.timer <= 0) { this.state = 'wander'; this.timer = 4; }
        break;
      }
      case 'refuge': {
        // Running for the door; through it, and gone until it calms down
        // (PedSystem.hidden brings them back out).
        const d = this.door;
        this.speed = 5; this.anim = 'run';
        const tx = d.x + d.nx * 0.15, tz = d.z + d.nz * 0.15, dd = dist(this.x, this.z, tx, tz);
        if (dd < 0.5) { g.peds.hideIn(this, d); return; }
        if (this.timer <= 0) { this.state = 'flee'; this.timer = rand.range(4, 7); this.door = null; break; }
        this.heading = dampAngle(this.heading, this.steerFree(Math.atan2(tx - this.x, tz - this.z), true, 1.2), 10, dt);
        if (!this.move(dt, true)) this.heading = this.steerFree(this.heading + 0.8, true);
        break;
      }
      case 'peek': {
        // Back out once it is over: a look round from the doorway first.
        this.speed = 0; this.anim = this.replyT > 0 ? 'talk' : 'idle';
        if (this.replyT > 0) this.replyT -= dt;
        const f = this.faceP;
        if (f) this.heading = dampAngle(this.heading, Math.atan2(f.x - this.x, f.z - this.z), 3, dt);
        if (this.timer <= 0) { this.state = 'wander'; this.faceP = null; this.timer = rand.range(2, 5); this.doorCd = 30; }
        break;
      }
      case 'duck': {
        // Down on their heels, hands over the head, until it seems to stop.
        this.speed = 0;
        this.anim = 'crouch';
        if (this.timer <= 0) { this.state = 'flee'; this.timer = rand.range(6, 10); }
        break;
      }
      case 'phone': {
        // Calling the police after witnessing a crime.
        this.speed = 0;
        this.anim = 'phone';
        if (this.witnessCall && g.speech && rand() < dt * 0.35) g.speech.say(this, 'copCall', { cd: 3 });
        if (this.timer <= 0) {
          g.police.report(this.crimeSeverity || 1, this.crimeX, this.crimeZ);
          this.witnessCall = false;
          this.state = 'flee';
          this.threat = { x: this.crimeX, z: this.crimeZ };
          this.timer = 10;
        }
        break;
      }
      case 'hands': {
        this.speed = 0;
        this.anim = 'hands';
        if (this.mugged && this.muggedT > 0) { this.muggedT -= dt; if (this.muggedT <= 0) this.timer = 0; }
        if (this.timer <= 0) { this.state = 'flee'; this.threat = { x: g.player.x, z: g.player.z }; this.timer = 8; }
        break;
      }
      case 'cower': {
        this.speed = 0;
        this.anim = 'hands';
        if (this.timer <= 0) { this.state = 'wander'; }
        break;
      }
      case 'idle': {
        this.speed = 0;
        this.anim = 'idle';
        break;
      }
      case 'watch': {
        this.speed = 0;
        this.anim = this.replyT > 0 ? 'talk' : 'idle';
        if (this.replyT > 0) this.replyT -= dt;
        if (this.faceP) { const f = this.faceP; this.heading = dampAngle(this.heading, Math.atan2(f.x - this.x, f.z - this.z), 6, dt); }
        if (this.timer <= 0) this.faceP = null;
        if (this.timer <= 0) { this.state = 'wander'; this.timer = rand.range(2, 5); }
        break;
      }
      case 'film': {
        // Phone up, filming what just happened.
        this.speed = 0;
        this.anim = 'photo';
        const F = this.filmAt;
        if (F && this.ring) {
          // Round a fight: to a place in the ring first, then filming or
          // shouting at it.
          const R = this.ring, sx = F.x + Math.sin(R.a) * R.r, sz = F.z + Math.cos(R.a) * R.r;
          if (dist(this.x, this.z, sx, sz) > 0.7 && !g.grid.blocked(sx, sz)) {
            this.speed = this.walkSpeed || 1.3; this.anim = 'walk';
            this.heading = dampAngle(this.heading, Math.atan2(sx - this.x, sz - this.z), 6, dt);
            if (!this.move(dt, true)) R.a += dt * 0.8; // (round whatever is in the way)
            break;
          }
          if (R.cheer) {
            this.anim = 'talk';
            if (rand() < dt * 0.3 && g.speech) g.speech.say(this, 'fightCheer', { cd: 3 });
          }
        }
        // (a selfie: the back to the sight, the phone held out in front)
        if (this.selfie) this.anim = 'selfie';
        if (F) this.heading = dampAngle(this.heading, Math.atan2(F.x - this.x, F.z - this.z) + (this.selfie ? Math.PI : 0), 5, dt);
        if (this.timer <= 0) { this.state = 'wander'; this.filmAt = null; this.ring = null; this.selfie = false; this.timer = rand.range(2, 5); }
        break;
      }
      case 'choked': {
        // Held from behind (the player places the body).
        this.speed = 0;
        this.anim = 'choked';
        if (!this.game.player.choke || this.game.player.choke.p !== this) { this.state = 'flee'; this.threat = { x: this.game.player.x, z: this.game.player.z }; this.timer = 10; }
        break;
      }
      case 'hail': {
        // An arm up for a taxi; once it waits at the kerb, round to its rear door.
        const v = this.cab;
        if (!v || v.removed || v.dead || this.timer <= 0) { this.state = 'wander'; this.cab = null; this.timer = 3; break; }
        this.speed = 0;
        this.anim = 'hail';
        this.heading = dampAngle(this.heading, Math.atan2(v.x - this.x, v.z - this.z), 6, dt);
        if (v.ai && v.ai.mode === 'stop' && v.speed < 1 && dist(this.x, this.z, v.x, v.z) < 11) {
          const c = Math.cos(v.heading), s = Math.sin(v.heading);
          // (right rear door: 0.4 m behind the middle, a metre out)
          const lx = -(v.halfW + 0.55), lz = -0.4;
          this.door = { x: v.x + lx * c + lz * s, z: v.z - lx * s + lz * c };
          this.state = 'cab'; this.timer = 12;
        }
        break;
      }
      case 'cab': {
        const v = this.cab;
        if (!v || v.removed || v.dead || !v.ai || v.ai.mode !== 'stop' || this.timer <= 0) { this.state = 'wander'; this.cab = null; this.timer = 3; break; }
        this.speed = Math.max(this.walkSpeed || 1.3, 1.4);
        const D = this.door;
        this.heading = dampAngle(this.heading, Math.atan2(D.x - this.x, D.z - this.z), 8, dt);
        if (!this.move(dt, true)) this.heading = this.steerFree(this.heading, true);
        const dd = dist(this.x, this.z, D.x, D.z);
        // (the rear door on the kerb side opens as the fare reaches it)
        if (dd < 1.6 && !this.cabDoor && v.doors) { this.cabDoor = true; v.openDoor(-1, false, 1.4); }
        if (dd < 0.6) this.remove();
        break;
      }
      case 'board': {
        // Getting on a bus at its stop.
        const v = this.bus;
        if (!v || v.dead || !v.ai || v.ai.dwellT <= 0 || this.timer <= 0) { this.state = 'wander'; this.bus = null; this.timer = rand.range(2, 5); break; }
        this.speed = Math.max(this.walkSpeed || 1.3, 1.3);
        const D = this.door;
        this.heading = dampAngle(this.heading, Math.atan2(D.x - this.x, D.z - this.z), 8, dt);
        if (!this.move(dt, true)) this.heading = this.steerFree(this.heading, true);
        if (dist(this.x, this.z, D.x, D.z) < 0.7) this.remove();
        break;
      }
      case 'toCross': {
        const X = this.xing;
        if (!X) { this.state = 'wander'; break; }
        this.speed = this.walkSpeed || 1.3;
        const dS = dist(this.x, this.z, X.sx, X.sz);
        if (dS > 0.5 && this.timer > 0) {
          this.heading = dampAngle(this.heading, Math.atan2(X.sx - this.x, X.sz - this.z), 8, dt);
          // (The curb is a step from the road: the last metres may brush it.)
          if (!this.move(dt, dS < 2) && dS > 1.2) { this.state = 'wander'; this.xing = null; this.xingT = 15; }
          if (this.state !== 'toCross' || dS > 1.2) break;
        }
        this.state = 'waitCross'; this.timer = 45;
        break;
      }
      case 'waitCross': {
        const X = this.xing, fur = g.world.furniture;
        this.speed = 0; this.anim = 'idle';
        this.heading = dampAngle(this.heading, Math.atan2(X.ex - X.sx, X.ez - X.sz), 6, dt);
        const st = fur.signalState(X.i), left = fur.signalLeft(X.i);
        if (st === 0 && left > (X.w + 2) / 1.2 + 1) { this.state = 'crossing'; this.timer = 40; } else if (this.timer <= 0) { this.state = 'wander'; this.xing = null; this.xingT = 20; }
        // Red, but nothing coming: the bold ones go anyway, briskly.
        else if (this.bold && this.timer < 42 && (this.redLook = (this.redLook || 0) - dt) <= 0) {
          this.redLook = 0.7;
          if (this.roadClear(X.sx, X.sz, X.ex, X.ez)) { X.jay = true; this.state = 'crossing'; this.timer = 30; }
        }
        break;
      }
      case 'crossing': {
        const X = this.xing;
        if (!X) { this.state = 'wander'; break; }
        this.speed = (this.hurryT || 0) > g.time ? 3.4 : X.jay ? Math.max(this.walkSpeed || 1.3, 1.75) : Math.max(this.walkSpeed || 1.3, 1.3);
        this.heading = dampAngle(this.heading, Math.atan2(X.ex - this.x, X.ez - this.z), 6, dt);
        if (!this.move(dt, true)) this.heading = this.steerFree(this.heading, true);
        const onRoad = g.grid.type(this.x, this.z) === T.ROAD;
        if (onRoad) X.wasRoad = true;
        const dE = dist(this.x, this.z, X.ex, X.ez);
        if (dE < 0.7 || (X.wasRoad && !onRoad && dE < 3) || this.timer <= 0) {
          this.state = 'wander'; this.xing = null; this.xingT = 25; this.timer = rand.range(3, 8);
        }
        break;
      }
      case 'toBench': {
        if (!this.bench || this.bench.closed) { this.releaseActivity(); this.state = 'wander'; break; }
        const ax = this.seatAX, az = this.seatAZ;
        const d = dist(this.x, this.z, ax, az);
        this.speed = this.walkSpeed || 1.3;
        this.heading = dampAngle(this.heading, Math.atan2(ax - this.x, az - this.z), 6, dt);
        if (d > 0.35) {
          // The last steps to a café chair go between the tables (the grid's
          // cells are coarser than a terrace).
          if (this.bench.slots && d < 3) {
            const k = Math.min(1, (this.speed * dt) / d);
            this.x += (ax - this.x) * k; this.z += (az - this.z) * k;
          } else if (!this.move(dt, true)) this.heading = this.steerFree(this.heading, true);
        }
        if (d < 0.45) {
          this.x = this.seatX; this.z = this.seatZ; this.heading = this.seatH;
          this.state = 'sit'; this.timer = rand.range(20, 70);
        } else if (this.timer <= 0) { this.releaseActivity(); this.state = 'wander'; this.timer = 3; }
        break;
      }
      case 'sit': {
        this.speed = 0;
        this.anim = this.feeding ? 'sitFeed' : 'sit';
        // Nobody stays on a bench in the rain.
        if (WEATHER.rain > 0.4 && this.timer > 1.5) this.timer = rand.range(0.3, 1.5);
        if (this.timer <= 0 || !this.bench || this.bench.closed) {
          this.releaseActivity();
          this.x = this.seatAX; this.z = this.seatAZ;
          this.state = 'wander'; this.timer = rand.range(4, 9);
        }
        break;
      }
      case 'feed': {
        // Throwing bread to the pigeons (the pigeon system keeps the rhythm
        // and ends it).
        this.speed = 0;
        this.anim = 'feed';
        if (WEATHER.rain > 0.4) this.timer = 0;
        if (this.timer <= 0 || !this.feeding) { this.feeding = null; this.state = 'wander'; this.timer = rand.range(3, 7); }
        break;
      }
      case 'chat': {
        const q = this.partner;
        this.speed = 0;
        this.anim = 'talk';
        if (WEATHER.rain > 0.4 && this.timer > 4 && !(this.h.umbrella && this.h.umbrella.visible)) this.timer = rand.range(1, 4);
        if (!q || q.removed || q.dead || q.state !== 'chat' || this.timer <= 0) {
          this.greetT = 0;
          this.releaseActivity();
          this.state = 'wander'; this.timer = rand.range(3, 8);
          if (this.leader) this.state = 'follow';
          else if (!this.followers || !this.followers.length) this.heading += rand.range(1.5, 4.5);
          break;
        }
        this.heading = dampAngle(this.heading, Math.atan2(q.x - this.x, q.z - this.z), 5, dt);
        // Walk up to each other first.
        if (dist(this.x, this.z, q.x, q.z) > 1.35) {
          this.speed = 1.1;
          if (this.move(dt, true)) { this.anim = 'walk'; this.timer += dt; break; }
          this.speed = 0;
        }
        if (this.greetT === -1) {
          this.greetT = 2.1; this.timer += 2.1;
          if (q.greetT !== 2.1 && g.speech && dist(this.x, this.z, g.player.x, g.player.z) < 18) g.speech.say(this, 'greetFriend', { cd: 2 });
        }
        if (this.greetT > 0) {
          // (close in for it: cheek to cheek, or an arm's length)
          const dq = dist(this.x, this.z, q.x, q.z), want = this.greetK === 'bise' ? 0.6 : 0.85;
          this.greetT -= dt; this.anim = this.greetK; if (this.greetT <= 0) this.greetT = 0;
          if (dq > want + 0.04 && this.greetT > 1.3) { this.speed = 0.7; if (this.move(dt, true)) this.anim = 'walk'; else this.speed = 0; }
          break;
        }
        {
          // (then a step back to talk)
          const dq = dist(this.x, this.z, q.x, q.z);
          if (dq < 1.0 && dq > 0.01) {
            const ux = (this.x - q.x) / dq, uz = (this.z - q.z) / dq, nx = this.x + ux * 0.5 * dt, nz = this.z + uz * 0.5 * dt;
            if (!g.grid.blocked(nx, nz)) { this.x = nx; this.z = nz; }
          }
        }
        this.chatT -= dt;
        if (this.chatT <= 0) {
          this.chatT = rand.range(3, 6);
          if (dist(this.x, this.z, g.player.x, g.player.z) < 18) g.speech.say(this, 'chat', { cd: 2, gap: 0.2 });
        }
        break;
      }
      case 'smoke': {
        // A drag every six seconds or so, then the smoke breathed out.
        this.speed = 0;
        this.anim = 'smoke';
        const t0 = this.smokeT || 0;
        this.smokeT = t0 + dt;
        const ph = this.smokeT % 6.5, k = ph < 0.5 ? ph / 0.5 : ph < 1.6 ? 1 : ph < 2.1 ? 1 - (ph - 1.6) / 0.5 : 0;
        this.h.smokeK = k * k * (3 - 2 * k);
        if (t0 % 6.5 < 2.4 && ph >= 2.4 && dist(this.x, this.z, g.player.x, g.player.z) < 30) {
          const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
          for (let i = 0; i < 2; i++) g.effects.smoke(new THREE.Vector3(this.x + fx * (0.25 + i * 0.12), 1.62 * (this.h.root.scale.y || 1), this.z + fz * (0.25 + i * 0.12)), 0.82, 0.09);
        }
        if (this.timer <= 0) { this.state = 'wander'; this.h.smokeK = 0; this.timer = rand.range(3, 8); }
        break;
      }
      case 'toBody': case 'aid': this.aidUpdate(dt); break;
      case 'grab': this.grabUpdate(dt); break;
      case 'toShelter': {
        const s = this.dryAt;
        if (!s || s.user !== this || this.timer <= 0 || (s.f && s.f.closed) || WEATHER.rain < 0.25) {
          // (out of reach, across a road: left alone for a while)
          if (s && this.timer <= 0) s.skipT = g.time + 60;
          if (s && s.user === this) s.user = null;
          this.state = 'wander'; this.dryAt = null; this.dryT = 1; break;
        }
        this.speed = WEATHER.rain > 0.3 ? 3.0 : 1.4;
        const dd = dist(this.x, this.z, s.x, s.z);
        if (dd < 0.3) { this.state = 'shelter'; this.timer = rand.range(90, 240); this.waitAnim = rand() < 0.35 ? 'phone' : 'idle'; break; }
        this.heading = dampAngle(this.heading, this.steerFree(Math.atan2(s.x - this.x, s.z - this.z), dd < 3, 1), 9, dt);
        if (!this.move(dt, dd < 3)) this.heading = this.steerFree(this.heading + 0.8, false);
        break;
      }
      case 'shelter': {
        // Waiting, looking out at the rain; off again once it eases.
        const s = this.dryAt;
        this.speed = 0; this.anim = this.waitAnim || 'idle';
        if (s) this.heading = dampAngle(this.heading, s.h, 4, dt);
        if (WEATHER.rain < 0.2) this.timer = Math.min(this.timer, rand.range(1, 5));
        if (!s || this.timer <= 0 || (s.f && s.f.closed)) {
          if (s && s.user === this) s.user = null;
          this.dryAt = null; this.state = 'wander'; this.timer = rand.range(3, 8); this.dryT = 30;
        }
        break;
      }
      case 'toAtm': {
        const a = this.atm;
        if (!a || a.out || (a.user && a.user !== this)) { this.state = 'wander'; this.atm = null; break; }
        this.speed = this.walkSpeed || 1.3;
        const dd = dist(this.x, this.z, a.x, a.z);
        if (dd < 0.35) { this.state = 'atm'; this.timer = rand.range(12, 24); this.heading = Math.atan2(-a.nx, -a.nz); break; }
        if (this.timer <= 0) { this.state = 'wander'; this.atm = null; break; }
        this.heading = dampAngle(this.heading, this.steerFree(Math.atan2(a.x - this.x, a.z - this.z), false, 1.2), 8, dt);
        if (!this.move(dt, false)) this.heading = this.steerFree(this.heading + 0.8, false);
        break;
      }
      case 'atm': {
        // Card in, code, notes out.
        const a = this.atm;
        if (!a) { this.state = 'wander'; break; }
        this.speed = 0;
        this.anim = 'atm';
        this.heading = Math.atan2(-a.nx, -a.nz);
        if (a.out) { this.state = 'wander'; this.atm = null; break; } // (blown up while he queued)
        if (this.timer <= 0) {
          this.cashT = 90; // (notes in the pocket for a while: worth mugging)
          if (g.atmRaid && a.key) g.atmRaid.skimmed(a); // (a skimmer on it: atmRaid.js)
          this.state = 'wander'; this.atm = null; this.heading += Math.PI; this.timer = rand.range(3, 8);
        }
        break;
      }
      case 'window': {
        this.speed = 0;
        this.anim = 'look';
        if (this.timer <= 0) { this.state = 'wander'; this.heading += Math.PI * (rand() < 0.5 ? 0.5 : -0.5); this.timer = rand.range(3, 8); }
        break;
      }
      case 'call': {
        this.speed = 0.75;
        this.anim = 'phone';
        this.steerCourse(dt);
        if (!this.move(dt, false)) this.heading = this.steerFree(this.heading + rand.range(-0.5, 0.5), false);
        if (this.timer <= 0) { this.state = 'wander'; this.timer = rand.range(3, 8); }
        break;
      }
      case 'follow': {
        this.followUpdate(dt);
        break;
      }
      case 'kiss': {
        // A kiss on the pavement: up close, face to face, a few seconds.
        const q = this.partner;
        this.speed = 0; this.anim = 'kiss'; this.h.kissUp = !!this.leader;
        if (!q || q.removed || q.dead || q.state !== 'kiss' || this.timer <= 0) {
          this.releaseActivity();
          this.state = this.leader ? 'follow' : 'wander'; this.timer = rand.range(3, 8);
          break;
        }
        const dq = dist(this.x, this.z, q.x, q.z);
        if (dq > 3) { this.timer = 0; break; }
        this.heading = dampAngle(this.heading, Math.atan2(q.x - this.x, q.z - this.z), 6, dt);
        if (dq > 0.42) {
          this.speed = 0.6;
          if (this.move(dt, true)) { this.anim = dq > 0.8 ? 'walk' : 'kiss'; if (dq > 0.8) this.timer += dt; } else this.speed = 0;
        }
        break;
      }
      case 'dodge': {
        this.speed = 4.5;
        this.anim = 'run';
        if (!this.move(dt, true)) this.heading += Math.PI;
        if (this.timer <= 0) { this.state = 'wander'; this.timer = rand.range(2, 5); }
        break;
      }
    }
  }
}

// A red disc with a white handset: a witness calling the police.
function phoneIcon() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#d62828'; x.beginPath(); x.arc(32, 32, 29, 0, Math.PI * 2); x.fill();
  x.lineWidth = 3; x.strokeStyle = '#fff'; x.stroke();
  x.fillStyle = '#fff'; x.translate(32, 32); x.rotate(-Math.PI / 4);
  const r = (px, py, w, h, rr) => { x.beginPath(); x.roundRect(px, py, w, h, rr); x.fill(); };
  r(-5, -15, 10, 30, 4); r(-11, -18, 13, 10, 4); r(-11, 8, 13, 10, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class PedSystem {
  constructor(game) {
    this.game = game;
    this.callers = []; // witnesses phoning the police
    this.list = [];
    this.dropped = []; // bags let go in a panic, on the ground a while
    this.hidden = []; // people who ran indoors from danger (unhide)
    this.target = null; // a number overrides the crowd size of the quality level
    this.spawnCd = 0;
    this.groundSpeed = 0; // (m/s, the player's, see update)
  }

  // Friends and couples walking together (one or two with the leader).
  spawnGroup(L) {
    const g = this.game.grid, n = rand() < 0.75 ? 1 : 2;
    // Two of them, half the time a couple: closer, hand in hand, the odd
    // kiss on the way (systems/couples.js: when one of them falls).
    const couple = n === 1 && rand() < 0.5;
    L.followers = [];
    L.walkSpeed = rand.range(0.95, 1.25);
    const fx = Math.sin(L.heading), fz = Math.cos(L.heading);
    for (let k = 0; k < n; k++) {
      const side = n === 1 ? (rand() < 0.5 ? -1 : 1) : (k ? 1 : -1);
      let x = L.x + fz * side * 0.72, z = L.z - fx * side * 0.72;
      if (g.blocked(x, z)) { x = L.x - fx * 0.95; z = L.z - fz * 0.95; }
      if (g.blocked(x, z)) { x = L.x; z = L.z; }
      let f = this.spawnCiv(x, z, couple ? { outfit: this.partnerOutfit(L) } : {});
      if (couple && f.h.avatarName && f.h.avatarName === L.h.avatarName) {
        // (not two of the same person)
        f.remove(); this.list.splice(this.list.indexOf(f), 1);
        f = this.spawnCiv(x, z, { outfit: this.partnerOutfit(L) });
      }
      f.leader = L; f.side = side; f.back = rand.range(0, 0.25);
      f.state = 'follow'; f.heading = L.heading;
      L.followers.push(f);
    }
    if (couple) {
      const f = L.followers[0];
      L.couple = f; f.couple = L; f.back = 0; f.gap = 0.58;
      f.walkSpeed = L.walkSpeed = rand.range(0.9, 1.15);
      if (this.game.couples) this.game.couples.add(L, f);
    }
  }

  // Clothes for the other half of a couple: mostly the other sex.
  partnerOutfit(L) {
    const want = rand() < 0.8 ? !(L.outfit && L.outfit.female) : !!(L.outfit && L.outfit.female);
    let o = randomOutfit();
    for (let k = 0; k < 12 && o.female !== want; k++) o = randomOutfit();
    o.shopping = null; // (a hand free for the other's)
    return o;
  }

  spawnCiv(x, z, opts) {
    const g = this.game;
    let jog = false;
    if (!opts && rand() < 0.08 && g.sky.night < 0.5 && WEATHER.rain < 0.2) {
      // Joggers along the Saône and across Bellecour.
      opts = { outfit: { ...randomOutfit(), role: 'sport', legs: 'shorts', sleeves: 'short', jacket: null, bag: null, hat: null, shoes: 0xf0f0f0 } };
      jog = true;
    }
    const p = new Ped(this.game, x, z, opts);
    p.jogger = jog;
    // A coffee to go (mornings most), finished on the way.
    const hr = g.sky.time ?? 12;
    if (!jog && !opts && hr > 6.5 && hr < 18 && WEATHER.rain < 0.3 && rand() < (hr < 11 ? 0.2 : 0.09)) p.cup = { left: rand.range(50, 180), t: rand.range(0, 8) };
    // Late at night, some are coming home from the bars the worse for wear.
    if (!jog && !opts && (hr > 22 || hr < 3.5) && rand() < (g.sky.weekday === 4 || g.sky.weekday === 5 ? 0.2 : 0.11)) {
      p.drunk = { k: rand.range(0.55, 1), stumbleT: rand.range(5, 14), singT: rand.range(2, 9) };
      p.walkSpeed = rand.range(0.75, 1.05);
      p.h.drunkK = p.drunk.k; p.h.drunkPh = rand() * 6.28;
      if (!(p.outfit && p.outfit.female) && rand() < 0.5) p.bold = true;
    }
    this.list.push(p);
    return p;
  }

  // The carriageways inside the Fête des Lumières perimeter while it is up
  // (world/fetePerimeter.js): no cars, people walk all over them.
  // Dry spots to wait out a shower: under the open shops' awnings, in the
  // bus shelters, in building doorways. A 16 m cell index, made once.
  shelterSpots(x, z) {
    const g = this.game, W = g.world;
    if (!this.dry) {
      const cells = new Map(), put = (s) => {
        if (g.grid.blocked(s.x, s.z)) return;
        const k = Math.floor(s.x / 16) * 65536 + Math.floor(s.z / 16);
        let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(s);
      };
      for (const s of W.awnSpots || []) put({ x: s.x, z: s.z, h: Math.atan2(s.nx, s.nz), f: s.f, user: null });
      for (const s of (W.furniture && W.furniture.shelters) || []) {
        const fx = Math.sin(s.ry), fz = Math.cos(s.ry), rx = fz, rz = -fx;
        for (const o of [-0.9, 0, 0.9]) put({ x: s.x + fx * 0.25 + rx * o, z: s.z + fz * 0.25 + rz * o, h: s.ry, user: null });
      }
      for (const d of W.streetDoors || []) {
        // (just out of the door, under the lintel, facing the street)
        let sx = d.x + d.nx * 0.3, sz = d.z + d.nz * 0.3, h = Math.atan2(d.nx, d.nz);
        if (g.grid.blocked(sx, sz)) { sx = d.x - d.nx * 0.3; sz = d.z - d.nz * 0.3; h += Math.PI; }
        put({ x: sx, z: sz, h, user: null });
      }
      this.dry = cells;
    }
    const cand = [];
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const c = this.dry.get((cx + i) * 65536 + cz + j);
      if (c) for (const s of c) {
        if ((s.f && s.f.closed) || s.skipT > g.time) continue;
        const u = s.user;
        if (u && !u.removed && !u.dead && u.dryAt === s && (u.state === 'toShelter' || u.state === 'shelter')) continue;
        const d = Math.abs(s.x - x) + Math.abs(s.z - z);
        if (d < 26) cand.push([d, s]);
      }
    }
    // The nearest few on this side of the street (no road on the way).
    cand.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < Math.min(5, cand.length); k++) {
      const s = cand[k][1], L = Math.hypot(s.x - x, s.z - z), n = Math.ceil(L / 1.2);
      let ok = true;
      for (let i = 1; i < n && ok; i++) {
        const t = g.grid.type(x + (s.x - x) * i / n, z + (s.z - z) * i / n), a = L * i / n;
        if (g.grid.constructor.blocks(t) || (t === T.ROAD && a > 3 && L - a > 2)) ok = false;
      }
      if (ok) return s;
    }
    return null;
  }

  carFree(x, z) {
    const per = this.game.world.bellecour && this.game.world.bellecour.perimeter;
    return !!(per && per.active && per.inside(x, z));
  }

  findSpawn(px, pz, minR, maxR, needHidden = true) {
    const g = this.game.grid, cam = this.game.camera;
    for (let tries = 0; tries < 30; tries++) {
      const a = rand() * Math.PI * 2, r = rand.range(minR, maxR);
      const x = px + Math.sin(a) * r, z = pz + Math.cos(a) * r;
      const t = g.type(x, z);
      if (t !== T.OPEN && t !== T.PLAZA && !(t === T.ROAD && this.carFree(x, z))) continue;
      const db = g.distB(x, z);
      // Along the facades, or out on a paved square (not on an island
      // between lanes: no road within 2.5 m).
      if (t === T.OPEN && (db < 0.8 || (db > 4 && (db > 14 || g.isRoad(x + 2.5, z) || g.isRoad(x - 2.5, z) || g.isRoad(x, z + 2.5) || g.isRoad(x, z - 2.5))))) continue;
      if (needHidden && r < 80) {
        // Not in plain sight: behind a building or outside the view cone.
        const fx = -Math.sin(this.game.cam.yaw), fz = -Math.cos(this.game.cam.yaw);
        const dx = x - cam.position.x, dz = z - cam.position.z;
        const inFront = (dx * fx + dz * fz) / Math.hypot(dx, dz) > 0.5;
        if (inFront && g.lineOfSight(cam.position.x, cam.position.z, x, z)) continue;
      }
      return { x, z };
    }
    return null;
  }

  // The buildings' street doors within reach of the player (refreshed every
  // couple of seconds).
  doorsNear(px, pz) {
    const g = this.game, all = g.world.streetDoors;
    if (!all) return [];
    if (!this.nearDoors || g.time > this.nearDoorsT) {
      this.nearDoorsT = g.time + 2;
      this.nearDoors = all.filter((d) => Math.abs(d.x - px) < 45 && Math.abs(d.z - pz) < 45);
    }
    return this.nearDoors;
  }

  // A door to hide behind for someone fleeing: the nearest within 14 m that
  // is not towards the danger, with nothing built in the way.
  refugeDoor(p) {
    const g = this.game, pl = g.player, T = p.threat;
    if (g.interior || this.hidden.length >= 14) return null;
    const doors = this.doorsNear(pl.x, pl.z), dp = dist(p.x, p.z, T.x, T.z);
    let best = null, bd = 14;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      const dd = dist(p.x, p.z, d.x, d.z);
      if (dd >= bd) continue;
      const dt = dist(d.x, d.z, T.x, T.z);
      if (dt < 6 || dt < dp - 2.5) continue;
      if (!g.grid.lineOfSight(p.x, p.z, d.x + d.nx * 0.5, d.z + d.nz * 0.5)) continue;
      bd = dd; best = d;
    }
    return best;
  }

  // Through the door: kept aside (looks and where the danger was) to come
  // back out of the same door a while after it calms down.
  hideIn(p, d) {
    const g = this.game, F = p.refugeFrom || p.threat || { x: p.x, z: p.z };
    this.hidden.push({ d, outfit: p.outfit, fx: F.x, fz: F.z, back: g.time + rand.range(18, 45) });
    g.stats.hid = (g.stats.hid || 0) + 1;
    p.remove();
  }

  // Those who hid come back out when the shooting has stopped and the
  // police are not after the player near by (one at a time per door).
  unhide() {
    const g = this.game, pl = g.player, H = this.hidden;
    const quiet = g.weapons.lastShotT === undefined || g.time - g.weapons.lastShotT > 12;
    for (let i = H.length - 1; i >= 0; i--) {
      const o = H[i], d = o.d, dp = dist(d.x, d.z, pl.x, pl.z);
      // (far from the player: forgotten, the crowd fills itself)
      if (dp > 110 || g.time > o.back + 240) { H.splice(i, 1); continue; }
      if (g.time < o.back) continue;
      if (!quiet || (g.police.wanted > 0 && dp < 45) || dp < 4) { o.back = g.time + rand.range(6, 12); continue; }
      let busy = false;
      for (let j = 0; j < this.list.length && !busy; j++) { const q = this.list[j]; busy = !q.dead && Math.abs(q.x - d.x) < 1.2 && Math.abs(q.z - d.z) < 1.2; }
      if (busy) { o.back = g.time + 2; continue; }
      H.splice(i, 1);
      const p = this.spawnCiv(d.x + d.nx * 0.4, d.z + d.nz * 0.4, { outfit: o.outfit });
      p.heading = p.vh = Math.atan2(d.nx, d.nz);
      p.state = 'peek'; p.timer = rand.range(3, 6); p.faceP = { x: o.fx, z: o.fz }; p.fromDoor = true; p.doorCd = 30;
      if (g.speech && rand() < 0.6) { g.speech.say(p, 'peekOut', { cd: 3 }); p.replyT = 1.2; }
      return; // (one a round)
    }
  }

  // A car through a puddle throws a sheet of water out of it
  // (puddles.js: the sides whose tyres are in it, how much, how far):
  // whoever stands there is soaked, the more the deeper and faster.
  splashes() {
    const g = this.game, pl = g.player, S = g.speech, sheets = g.puddles.sheets;
    for (const [v, sh] of sheets) {
      if (v.isBoat || v.def.bike || v.dead || g.time - sh.t > 0.15) continue;
      if (Math.abs(v.x - pl.x) > 60 || Math.abs(v.z - pl.z) > 60) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const k = Math.min(1, sh.kg / 3), R = sh.reach;
      const hit = (x, z) => { const s = splashSide(v, fx, fz, x, z, R); return s && sh.side & (s > 0 ? 1 : 2) ? s : 0; };
      let sheet = 0;
      for (let j = 0; j < this.list.length; j++) {
        const p = this.list[j];
        if (p.dead || p.inVehicle || p.fly || p.rag || (p.splashAt ?? -99) > g.time - 12) continue;
        const s = hit(p.x, p.z);
        if (!s) continue;
        p.splashAt = g.time; sheet = s;
        p.h.flinch(fz * s, -fx * s, 0.35 + 0.4 * k, 'chest', p.vh ?? p.heading);
        if (k > 0.25 && !p.cop && !p.persistent && !p.brain && CALM.has(p.state) && p.state !== 'sit') {
          p.releaseActivity();
          p.state = 'watch'; p.timer = rand.range(2, 3.5); p.faceP = { x: v.x + v.vx * 0.6, z: v.z + v.vz * 0.6 }; p.speed = 0;
        }
        if (S && k > 0.15) S.say(p, v === pl.vehicle ? 'splashed' : 'splashedAny', { cd: 5, force: v === pl.vehicle });
      }
      if (!pl.vehicle && !pl.dead && (pl.splashAt ?? -99) < g.time - 6) {
        const s = hit(pl.x, pl.z);
        if (s) {
          pl.splashAt = g.time; sheet = s;
          pl.stains.wet = Math.max(pl.stains.wet, 0.4 + 0.6 * k);
          pl.h.flinch(fz * s, -fx * s, 0.3 + 0.35 * k, 'chest', pl.heading);
          pl.glanceAt(v.x, v.z, 1.5);
        }
      }
      if (sheet) {
        const dp = Math.hypot(v.x - pl.x, v.z - pl.z);
        if (dp < 40) g.audio.noiseBurst(0.35, 1400, (0.15 + 0.25 * k) * (1 - dp / 40));
      }
    }
  }

  // A siren going by: heads turn and follow it, a few stop to watch;
  // those crossing in front of it hurry over.
  sirenLook() {
    const g = this.game, pl = g.player, S = g.traffic.sirens;
    for (let i = 0; i < S.length; i++) {
      const v = S[i];
      if (v.speed < 3 || Math.abs(v.x - pl.x) > 70 || Math.abs(v.z - pl.z) > 70) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      for (let j = 0; j < this.list.length; j++) {
        const p = this.list[j];
        if (p.dead || p.inVehicle || p.cop || p.persistent || p.brain) continue;
        const dx = p.x - v.x, dz = p.z - v.z;
        if (Math.abs(dx) > 22 || Math.abs(dz) > 22) continue;
        if (p.state === 'crossing') {
          const along = dx * fx + dz * fz;
          if (along > 0 && along < 25 && Math.abs(dx * fz - dz * fx) < 4) p.hurryT = g.time + 2;
          continue;
        }
        if ((p.state !== 'wander' && p.state !== 'idle') || (p.sirenAt ?? -99) > g.time - 25 || dx * dx + dz * dz > 14 * 14) continue;
        p.sirenAt = g.time;
        if (rand() < 0.45) { p.state = 'watch'; p.timer = rand.range(1.8, 3.5); p.faceP = v; p.speed = 0; }
      }
    }
  }

  // The player honks: people in front step aside and grumble, others turn.
  honk(v) {
    const sp = this.game.speech, ch = Math.sin(v.heading), cz = Math.cos(v.heading);
    let said = 0;
    for (const p of this.list) {
      if (p.dead || p.cop || p.inVehicle || p.persistent || !CALM.has(p.state)) continue;
      const dx = p.x - v.x, dz = p.z - v.z, d = Math.hypot(dx, dz);
      if (d > 18) continue;
      const ahead = dx * ch + dz * cz, side = dx * cz - dz * ch;
      const inFront = ahead > 0 && ahead < 14 && Math.abs(side) < 3;
      if (inFront && p.state !== 'sit') {
        p.releaseActivity();
        p.state = 'dodge'; p.timer = 0.9;
        p.heading = v.heading + (side >= 0 ? 1 : -1) * Math.PI / 2;
      }
      p.nearT = 0;
      if (sp && said < 2 && rand() < (inFront ? 1 : 0.25) && sp.say(p, 'honk', { cd: 6, gap: 0, force: inFront && !said })) said++;
    }
  }

  // Witnesses: civilians who see a crime call the police after a delay.
  // Something to see (a crash, a wreck burning, someone run over): a few
  // people nearby stop and film it on their phone.
  spectate(x, z, r = 35, n = 3, minD = 6, ring = false) {
    const g = this.game;
    if (ring) {
      // Those already round this fight follow it as it moves, and stay on.
      for (const p of this.list) {
        if (p.state !== 'film' || !p.ring || !p.filmAt || p.dead) continue;
        if (dist(p.filmAt.x, p.filmAt.z, x, z) > 8) continue;
        p.filmAt.x = x; p.filmAt.z = z; p.timer = Math.max(p.timer, 7);
      }
    }
    if ((this.specT || 0) > g.time) return;
    this.specT = g.time + 1.5;
    let took = 0;
    for (const p of this.list) {
      if (took >= n) break;
      if (p.dead || p.cop || p.inVehicle || p.persistent || p.brain || p.managed || p.rag || p.getup) continue;
      if (p.state !== 'wander' && p.state !== 'idle' && p.state !== 'watch' && p.state !== 'chat' && p.state !== 'phone' && p.state !== 'smoke') continue;
      const d = dist(p.x, p.z, x, z);
      if (d > r || d < minD || rand() < 0.35) continue;
      if (!g.grid.lineOfSight(p.x, p.z, x, z)) continue;
      p.releaseActivity();
      p.state = 'film'; p.filmAt = { x, z }; p.timer = rand.range(6, 14);
      // A fistfight: a loose ring round it, some filming, some egging on.
      p.ring = ring ? { a: Math.atan2(p.x - x, p.z - z) + rand.range(-0.5, 0.5), r: rand.range(3.4, 5), cheer: rand() < 0.5 } : null;
      if (took === 0 && g.speech) g.speech.say(p, ring ? 'fightCheer' : 'film', { cd: 5, gap: 0.3 });
      took++;
    }
    // (and one of them will post it, if the player is in it)
    if (took && g.viral) g.viral.filmed(ring ? 'fight' : null, x, z);
  }

  // A man in a balaclava walking by: those who see him coming stop and
  // stare, some say so, the timid hurry off the other way.
  maskLook(dt) {
    const g = this.game, pl = g.player;
    if (!pl.h.maskOn || pl.vehicle || pl.dead || g.interior) return;
    if ((this.maskT = (this.maskT || 0) - dt) > 0) return;
    this.maskT = 0.5;
    let said = false;
    for (const p of this.list) {
      if (p.dead || p.cop || p.inVehicle || p.persistent || p.brain || p.managed || p.rag || p.fly || p.getup) continue;
      if (p.state !== 'wander' && p.state !== 'idle' && p.state !== 'chat' && p.state !== 'smoke' && p.state !== 'window' && p.state !== 'phone') continue;
      const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz);
      if (d > 9 || d < 0.5 || (p.maskSeenT || 0) > g.time) continue;
      // (facing him, more or less)
      if ((Math.sin(p.heading) * dx + Math.cos(p.heading) * dz) / d < 0.2) continue;
      if (!g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) continue;
      p.maskSeenT = g.time + 40;
      if (rand() < 0.45) continue;
      p.releaseActivity();
      if (!p.bold && rand() < 0.4) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(2, 3.5); }
      else { p.state = 'watch'; p.timer = rand.range(1.5, 3); p.faceP = pl; p.speed = 0; }
      if (!said && g.speech) { said = true; g.speech.say(p, 'maskSeen', { cd: 6 }); }
    }
  }

  // A man walking about covered in blood: those who see him stare, step
  // back or hurry off; a policeman asks where it comes from.
  bloodLook(dt) {
    const g = this.game, pl = g.player;
    if ((this.bloodT = (this.bloodT || 0) - dt) > 0) return;
    this.bloodT = 0.6;
    if (pl.vehicle || pl.dead || pl.rag || g.interior || pl.swim) return;
    const amt = pl.stains.amount;
    if (amt < 0.35) return;
    let said = false;
    for (const p of this.list) {
      if (p.dead || p.inVehicle || p.persistent || p.brain || p.managed || p.rag || p.fly || p.getup) continue;
      if (p.state !== 'wander' && p.state !== 'idle' && p.state !== 'chat' && p.state !== 'smoke' && p.state !== 'phone' && p.state !== 'sit') continue;
      const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz);
      if (d > 7 || d < 0.5 || (p.bloodSeenT || 0) > g.time) continue;
      if ((Math.sin(p.heading) * dx + Math.cos(p.heading) * dz) / d < 0.3) continue;
      if (!g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) continue;
      p.bloodSeenT = g.time + 45;
      if (rand() > Math.min(0.85, 0.35 + amt * 0.25)) continue;
      if (p.cop) {
        if (g.police.wanted === 0 && g.speech) g.speech.say(p, 'bloodCop', { cd: 20 });
        continue;
      }
      if (p.state === 'sit') { if (!said && g.speech) { said = true; g.speech.say(p, 'bloodSeen', { cd: 6 }); } continue; }
      p.releaseActivity();
      if (!p.bold && rand() < Math.min(0.55, 0.3 + amt * 0.08)) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(2, 4); }
      else { p.state = 'watch'; p.timer = rand.range(1.5, 3.5); p.faceP = pl; p.speed = 0; }
      if (!said && g.speech) { said = true; g.speech.say(p, 'bloodSeen', { cd: 6 }); }
    }
  }

  // A body put in a boot (entities/player.js): those who saw it run or
  // stare, a cop who saw it starts the chase; any witness is a call.
  bootSeen(pl, v) {
    const g = this.game;
    let seen = 0, cop = false;
    for (const p of this.list) {
      if (p.dead || p.inVehicle || p.rag || p.fly || p.removed) continue;
      const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz);
      if (d > 22 || d < 0.5) continue;
      if ((Math.sin(p.heading) * dx + Math.cos(p.heading) * dz) / d < 0.2 && d > 5) continue;
      if (!g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) continue;
      seen++;
      if (p.cop) { cop = true; continue; }
      if (p.persistent || p.brain || p.managed) continue;
      p.releaseActivity();
      if (p.bold && rand() < 0.4) { p.state = 'watch'; p.timer = rand.range(2, 4); p.faceP = pl; p.speed = 0; }
      else { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(5, 9); }
      if (seen === 1 && g.speech) g.speech.say(p, 'bootSeen', { force: true });
    }
    if (cop) g.police.setWanted(Math.max(g.police.wanted, 3));
    else if (seen) g.police.crime(3, pl.x, pl.z, 'murder');
    return seen;
  }

  witness(severity, x, z, brawl = false, range = 40) {
    const g = this.game.grid;
    let caller = null, best = Infinity;
    for (const p of this.list) {
      if (p.dead || p.cop || p.inVehicle || p.ally) continue; // (Jo neither panics nor calls)
      const d = dist(p.x, p.z, x, z);
      if (d > range) continue;
      if (!g.lineOfSight(p.x, p.z, x, z)) continue;
      // Everyone nearby panics (a fistfight draws them in instead: spectate).
      if (CALM.has(p.state) && !brawl) {
        p.releaseActivity();
        if (p.state === 'sit' && p.seatAX !== undefined) { p.x = p.seatAX; p.z = p.seatAZ; }
        p.state = 'flee'; p.threat = { x, z }; p.timer = rand.range(6, 12);
        // Caught close to it: some drop and cover their head before running.
        if (d < 9 && rand() < 0.45) { p.state = 'duck'; p.timer = rand.range(2.5, 5); }
        if (d < 15 && rand() < 0.35 && this.game.speech) this.game.speech.say(p, 'panic', { cd: 6, gap: 0.3 });
      }
      if (d < best && p.state !== 'hands') { best = d; caller = p; }
    }
    if (caller && this.game.police.wanted < severity && !caller.witnessCall) {
      // The witness gets clear first, then phones: a few seconds in which
      // the player can still stop the call (a gun pointed at them, a blow).
      caller.releaseActivity();
      caller.state = 'flee'; caller.threat = { x, z }; caller.timer = 14;
      caller.callAfter = best < 15 ? rand.range(1.5, 3) : rand.range(0.3, 1);
      caller.crimeSeverity = severity;
      caller.crimeX = x; caller.crimeZ = z;
      caller.witnessCall = true;
      this.callers.push(caller);
      return caller;
    }
    return null;
  }

  // Bodies take room: people step apart instead of walking through each
  // other, and the player shoulders through a crowd - at a run, people
  // stumble aside; at a sprint, some go down.
  jostle(dt) {
    const g = this.game, pl = g.player;
    const near = [];
    for (const p of this.list) {
      if (p.removed || p.dead || p.inVehicle || p.rag || p.getup || p.managed || p.state === 'sit' || p.bench || p.hostage) continue;
      if (Math.abs(p.x - pl.x) > 30 || Math.abs(p.z - pl.z) > 30) continue;
      near.push(p);
    }
    const R = 0.56;
    for (let i = 0; i < near.length; i++) {
      const a = near[i];
      for (let j = i + 1; j < near.length; j++) {
        const b = near[j];
        const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        // (a couple walks closer than strangers do: hand in hand, kissing)
        const r = a.couple === b ? 0.36 : R;
        if (d2 >= r * r || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), push = (r - d) * 0.5 * Math.min(1, dt * 12) / d;
        a.x -= dx * push; a.z -= dz * push; b.x += dx * push; b.z += dz * push;
      }
    }
    if (pl.dead || pl.vehicle || pl.busy) return;
    for (const p of near) {
      const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
      if (d >= 0.62 || d < 1e-6) continue;
      const nx = dx / d, nz = dz / d;
      // Mostly the passer-by gives way.
      const o = 0.62 - d;
      p.x += nx * o * 0.8; p.z += nz * o * 0.8;
      pl.x -= nx * o * 0.2; pl.z -= nz * o * 0.2;
      const closing = (pl.vx || 0) * nx + (pl.vz || 0) * nz;
      if (closing < 3 || (p.bumpT || 0) > g.time) continue;
      p.bumpT = g.time + 1.2;
      const k = Math.min(1, closing / 7);
      if (closing > 5.5 && !p.cop && rand() < 0.55) {
        // Knocked over: an active fall, then back up.
        p.fly = { vx: pl.vx * 0.55 + nx * 1.2, vz: pl.vz * 0.55 + nz * 1.2, vy: 0.8, spin: 1.5 };
      } else {
        p.h.flinch(nx, nz, 0.5 + 0.5 * k, 'chest', p.vh ?? p.heading);
        p.shove = { x: nx * (1 + 2 * k), z: nz * (1 + 2 * k) };
      }
      // The player loses momentum and is jolted too.
      pl.speed *= 0.55; pl.vx *= 0.55; pl.vz *= 0.55;
      pl.h.flinch(-nx, -nz, 0.35 * k + 0.15, 'chest', pl.heading);
      g.audio.punch && g.audio.punch();
      if (g.speech) g.speech.say(p, 'bump', { cd: 4 });
      if (!p.cop && !p.persistent && !p.brain && CALM.has(p.state)) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 3; }
    }
  }

  lying() {
    let S = this.lyingS;
    const P = this.lyingP || (this.lyingP = []);
    let n = 0;
    P.length = 0;
    if (!(this.game.bodies && this.game.bodies.ready)) { this.lyingN = 0; return; }
    for (const p of this.list) {
      if (p.removed || p.inVehicle) continue;
      const r = p.rag;
      let ax, az, bx, bz;
      if (r && r.pp && r.headP && (p.dead || p.wounded || p.ko > 0 || r.down)) {
        ax = r.headP.x; az = r.headP.z;
        bx = r.pp.x + (r.pp.x - r.headP.x) * 1.3; bz = r.pp.z + (r.pp.z - r.headP.z) * 1.3;
      } else if (p.downed && !r) {
        const hx = Math.sin(p.heading) * 0.8, hz = Math.cos(p.heading) * 0.8;
        ax = p.x + hx; az = p.z + hz; bx = p.x - hx; bz = p.z - hz;
      } else continue;
      if (!S || S.length < 4 * (n + 1)) { const T2 = new Float64Array(Math.max(40, 8 * (n + 1))); if (S) T2.set(S); S = this.lyingS = T2; }
      S[4 * n] = ax; S[4 * n + 1] = az; S[4 * n + 2] = bx; S[4 * n + 3] = bz;
      P.push(p);
      n++;
    }
    this.lyingN = n;
  }

  // The passer-by the player would be talking to: the nearest calm one
  // in front of him within a few metres (or right beside him).
  addressee() {
    const pl = this.game.player;
    let best = null, bs = 1e9;
    const hx = Math.sin(pl.heading), hz = Math.cos(pl.heading);
    for (const p of this.list) {
      if (p.dead || p.removed || p.inVehicle || p.rag || p.fly || p.brain || p.wounded || p.ko) continue;
      if (!p.cop && (p.persistent || !CALM.has(p.state) && p.state !== 'watch')) continue;
      const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
      if (d > 7 || d < 0.01) continue;
      const front = (dx * hx + dz * hz) / d;
      if (front < 0.45 && d > 2.2) continue;
      const score = d * (1.6 - front);
      if (score < bs) { bs = score; best = p; }
    }
    return best;
  }

  // V greets, B provokes. The answer comes a moment later: a greeting back
  // (cold if you were rude before), or for a taunt a retort, a scared run,
  // or a fist fight from the touchy ones, more likely each time you insist.
  // Cops warn you, then book you for contempt on the third.
  // Whoever stands right in front of the player, within arm's reach.
  shoveTarget(pl) {
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    let best = null, bd = 1.45;
    for (const p of this.list) {
      if (p.dead || p.inVehicle || p.fly || p.rag || p.getup || p.hostage || p.state === 'sit' || p.persistent && !p.cop) continue;
      const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
      if (d > bd || (dx * fx + dz * fz) < d * 0.5) continue;
      bd = d; best = p;
    }
    return best;
  }

  // The nearest metro entrance whose top is within r (null if none).
  metroNear(x, z, r) {
    const ws = this.game.world.metroWells;
    if (!ws || !ws.length) return null;
    let best = null, bd = r;
    for (let i = 0; i < ws.length; i++) {
      const p = ws[i], t = p.at((p.x0 + p.x1) / 2, -0.7), d = Math.abs(t.x - x) + Math.abs(t.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // People coming up out of the metro, now and then, near the player.
  metroOut(dt) {
    const g = this.game, pl = g.player;
    if ((this.metroT = (this.metroT ?? 4) - dt) > 0) return;
    this.metroT = rand.range(5, 11) * (1 + g.sky.night * 1.5);
    if (g.interior || (g.sky.time > 1 && g.sky.time < 5.5)) return;
    const p = this.metroNear(pl.x, pl.z, 80);
    if (!p || this.alive > (this.lastTarget || 90)) return;
    const n = rand() < 0.3 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const ln = p.lanes.length ? p.lanes[Math.floor(rand() * p.lanes.length)] : null;
      const esc = !!(ln && ln.esc);
      const x = ln ? (ln.x0 + ln.x1) / 2 + rand.range(-0.15, 0.15) : (p.x0 + p.x1) / 2;
      const z0 = 8.6 + k * 1.1, at = p.at(x, z0);
      const q = this.spawnCiv(at.x, at.z);
      if (!q) return;
      q.x = at.x; q.z = at.z;
      q.well = { p, x, esc, end: 10 };
      q.metroZ = z0; q.metroY = -4.25;
      q.state = 'metroUp'; q.timer = 30;
      q.heading = q.vh = p.r + Math.PI;
    }
  }

  // An armed man (gun out) right in front of the player, within reach.
  grabGunTarget(pl) {
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    let best = null, bd = 1.5;
    for (const p of this.list) {
      if (p.dead || p.inVehicle || p.fly || p.rag || p.getup || p.hostage || p.knife || p.wrestT > 0 || p.disarmT > 0) continue;
      if (!(p.cop || p.swat || p.gunSound) || !p.h.gun.visible) continue;
      const dx = p.x - pl.x, dz = p.z - pl.z;
      if (Math.abs(dx) > bd || Math.abs(dz) > bd) continue;
      const d = Math.hypot(dx, dz);
      if (d > bd || (dx * fx + dz * fz) < d * 0.6) continue;
      bd = d; best = p;
    }
    return best;
  }

  // Shoved by the player: back a step or two, or over; then the reckoning.
  shoved(p, pl) {
    const g = this.game, S = g.speech, l = Math.hypot(p.x - pl.x, p.z - pl.z) || 1;
    const nx = (p.x - pl.x) / l, nz = (p.z - pl.z) / l;
    const female = !!(p.outfit && p.outfit.female);
    g.audio.punch && g.audio.noiseBurst(0.08, 500, 0.25);
    p.releaseActivity && p.releaseActivity();
    if (!p.cop && !p.brain && rand() < (female ? 0.35 : 0.22)) {
      p.fly = { vx: nx * rand.range(2.4, 3.2), vz: nz * rand.range(2.4, 3.2), vy: 0.4, spin: rand.range(1.2, 2) };
      p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(3, 5);
      if (S) S.say(p, 'bumpDown', { cd: 2, force: true });
      return;
    }
    p.h.flinch(nx, nz, 0.9, 'chest', p.vh ?? p.heading);
    p.shove = { x: nx * 2.6, z: nz * 2.6 };
    if (p.cop) {
      if (S) S.say(p, 'copOutrage', { force: true, cd: 0 });
      g.police.crime(1, pl.x, pl.z, 'assault');
      return;
    }
    if (p.brain) return;
    if (!female && p.bold && p.health > 40 && rand() < 0.5) {
      p.brain = rageBrain; p.rageT = 0; p.rageCd = 0.9;
      if (S) S.say(p, 'rage', { cd: 2, force: true });
      return;
    }
    if (rand() < 0.5) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(3, 6); }
    else { p.state = 'watch'; p.timer = 2.5; p.faceP = pl; p.speed = 0; }
    if (S) S.say(p, 'shoved', { cd: 2, force: true });
  }

  address(kind) {
    const g = this.game, pl = g.player, sp = g.speech;
    const p = this.addressee();
    const night = g.sky.night > 0.5;
    if (sp) sp.say(pl, kind === 'greet' ? (night ? 'playerGreetNight' : 'playerGreetDay') : 'playerTaunt', { force: true, cd: 0 });
    if (!p) return null;
    if (!this.replies) this.replies = [];
    if (this.replies.some((r) => r.p === p)) return p;
    p.releaseActivity && p.releaseActivity();
    if (p.state === 'sit' && p.seatAX !== undefined) { p.x = p.seatAX; p.z = p.seatAZ; }
    if (!p.cop) { p.state = 'watch'; p.timer = 3.5; p.faceP = pl; p.speed = 0; }
    if (g.time - (p.tauntAt ?? -99) > 25) p.tauntN = 0;
    if (kind === 'taunt') { p.tauntN = (p.tauntN || 0) + 1; p.tauntAt = g.time; }
    this.replies.push({ p, kind, t: rand.range(0.6, 0.9) });
    return p;
  }

  updateReplies(dt) {
    const L = this.replies;
    if (!L || !L.length) return;
    const g = this.game, pl = g.player, sp = g.speech;
    for (let i = L.length - 1; i >= 0; i--) {
      const r = L[i];
      if ((r.t -= dt) > 0) continue;
      L.splice(i, 1);
      const p = r.p;
      if (p.dead || p.removed || p.inVehicle || p.rag || p.brain) continue;
      const say = (k) => sp && sp.say(p, k, { force: true, cd: 0 });
      if (p.cop) {
        if (r.kind === 'greet') { say('greetCop'); continue; }
        if (p.tauntN >= 3 && g.police.wanted === 0) { say('copOutrage'); g.police.crime(1, pl.x, pl.z, 'outrage'); }
        else say('tauntCop');
        continue;
      }
      if (r.kind === 'greet') {
        say(p.tauntN > 0 ? 'greetCold' : g.sky.night > 0.5 ? 'greetNight' : 'greetBack');
        p.replyT = 1.2;
        continue;
      }
      const female = !!(p.outfit && p.outfit.female);
      const fight = (female ? 0.06 : 0.22) + 0.22 * (p.tauntN - 1);
      const scared = female ? 0.24 : 0.12;
      const x = rand();
      if (x < fight && p.health > 25 && !pl.vehicle && !g.interior) {
        p.state = 'wander'; p.faceP = null;
        p.brain = rageBrain; p.rageT = 0; p.rageCd = 0.9;
        say('tauntFight');
      } else if (x < fight + scared) {
        p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(4, 7); p.faceP = null;
        say('tauntScared');
      } else {
        say('tauntBack');
        p.replyT = 1.4; p.timer = 1.8;
      }
    }
  }

  // Threaten: pedestrians the player aims at raise their hands; kept in
  // the sights a couple of seconds at close range, they throw him their
  // wallet and run (a mugging: someone calls the police).
  aimedAt(p, dt = 0) {
    if (p.downed) { if (this.game.downed) this.game.downed.aimed(p, dt); return; }
    if (p.ally) { if (this.game.partner && !p.wounded) this.game.partner.say('joAimed', false, 10); return; }
    if (p.dead || p.cop || p.inVehicle || p.armedClerk || p.armedGuard) return; // (a cashier with his pump gun: interiors.js; cash-in-transit guards)
    if (p.heistLead) return; // (the bank manager already walking to his keypad: bankDefs.js)
    if (p.mugged && p.state !== 'hands') return;
    const g = this.game, pl = g.player;
    if (p.state !== 'hands') {
      p.releaseActivity();
      if (p.state === 'sit' && p.seatAX !== undefined) { p.x = p.seatAX; p.z = p.seatAZ; }
      p.state = 'hands'; p.timer = 5; p.heldT = 0;
      if (g.speech) g.speech.say(p, 'aimed', { cd: 6 });
    }
    else p.timer = Math.max(p.timer, 2);
    if (p.mugged || p.persistent || p.brain || p.rag || g.interior) return;
    const d = dist(p.x, p.z, pl.x, pl.z);
    p.heldT = (p.heldT || 0) + (d < 8 ? dt : dt * 0.3);
    if (p.heldT > 2 && d < 8) {
      p.mugged = true; p.muggedT = rand.range(0.7, 1.1);
      const l = d || 1;
      // (fresh from the cash machine, or at it: a fat wad)
      const rich = p.state === 'atm' || p.cashT > 0;
      g.pickups.dropCash(p.x + (pl.x - p.x) / l * Math.min(1.4, d * 0.5), p.z + (pl.z - p.z) / l * Math.min(1.4, d * 0.5), rich ? rand.int(80, 260) : rand.int(12, 90));
      p.cashT = 0;
      p.h.flinch((pl.x - p.x) / l, (pl.z - p.z) / l, 0.5, 'chest', p.vh ?? p.heading);
      if (g.speech) g.speech.say(p, 'mugged', { cd: 4, force: true });
      g.events.emit('mugging', p);
      g.police.crime(1, p.x, p.z, 'mugging');
    }
  }

  // Witnesses on the phone to the police: an icon over their heads (and a
  // blip on the minimap, hud.js) until the call goes through or is stopped.
  updateCallers() {
    if (!this.callers.length) return;
    for (let i = this.callers.length - 1; i >= 0; i--) {
      const p = this.callers[i];
      const on = !p.removed && !p.dead && p.witnessCall && (p.state === 'phone' || (p.state === 'flee' && p.callAfter != null));
      if (!on) {
        // (stopped before it went through)
        if (p.witnessCall && !p.removed && dist(p.x, p.z, this.game.player.x, this.game.player.z) < 70) this.game.hud.toast('Appel du témoin interrompu');
        p.witnessCall = false; p.callAfter = null;
        if (p.callIcon) { p.callIcon.removeFromParent(); p.callIcon = null; }
        this.callers.splice(i, 1);
        continue;
      }
      if (p.state === 'phone' && !p.callIcon) {
        if (!this.callMat) this.callMat = new THREE.SpriteMaterial({ map: phoneIcon(), depthTest: false, transparent: true });
        const s = new THREE.Sprite(this.callMat);
        s.scale.set(0.32, 0.32, 1); s.renderOrder = 5; s.userData.noBatch = true;
        p.callIcon = s; this.game.scene.add(s);
      }
      if (p.callIcon) {
        p.callIcon.position.set(p.x, 2.25 + Math.sin(this.game.time * 6) * 0.04, p.z);
      }
    }
  }

  update(dt) {
    const g = this.game, pl = g.player;
    this.updateReplies(dt);
    this.updateCallers();
    disposeSome();
    this.maskLook(dt);
    this.bloodLook(dt);
    this.metroOut(dt);
    for (let i = this.dropped.length - 1; i >= 0; i--) {
      const d = this.dropped[i];
      if (g.time - d.t > 120 || Math.abs(d.m.position.x - pl.x) + Math.abs(d.m.position.z - pl.z) > 220) { g.scene.remove(d.m); this.dropped.splice(i, 1); }
    }
    const px = pl.x, pz = pl.z;
    const night = g.sky.night;
    const base = this.target ?? (CROWD[g.gfx && g.gfx.quality] || 90);
    // The evenings of the Fête des Lumières fill the streets near the
    // square instead of emptying them.
    const fete = g.world.bellecour && g.world.bellecour.fete, c = g.world.bellecourCenter;
    // (and the whole Presqu'île inside its security perimeter).
    const per = g.world.bellecour && g.world.bellecour.perimeter;
    const festive = fete && fete.open && ((c && dist(px, pz, c.x, c.z) < 280) || (per && per.active && per.inside(px, pz)));
    const target = Math.round(base * (festive ? 1.25 : 1 - night * 0.55) * (1 - 0.3 * WEATHER.rain));
    this.spawnCd -= dt;
    // (how fast the ground under him goes by, smoothed over a second)
    if (this.gsX !== undefined && dt > 0) this.groundSpeed += (Math.min(200, dist(px, pz, this.gsX, this.gsZ) / dt) - this.groundSpeed) * Math.min(1, dt);
    this.gsX = px; this.gsZ = pz;
    let alive = 0;
    for (const p of this.list) if (!p.cop && !p.dead && !p.inVehicle) alive++;
    this.alive = alive; this.lastTarget = target; // (the checkpoints' visitors keep within it)
    if (this.spawnCd <= 0 && alive < target && !g.interior) {
      // A body takes a couple of ms to build: an empty street fills over a
      // few frames (the round goes on next frame when the time is up).
      const t0 = performance.now();
      // (seen from high up, a helicopter, a parachute: the ground round him
      // goes by at up to 80 m/s and the crowd was rebuilt as fast, a body or
      // a group of friends nearly every frame, for people a few pixels tall:
      // there it fills at a walk, one at a time)
      const cp = g.camera.position, high = this.groundSpeed > 15 && cp.y - reliefAt(cp.x, cp.z) > 40;
      this.spawnCd = high ? 0.35 : 0.1;
      // The crowd lives where it can be seen: from just round the corner
      // (never in plain sight under 80 m) out to 95 m. A street seen for the
      // first time (the start, a long drive, out of a door) fills at once.
      // Now and then someone comes out of a building's door near by.
      const doors = this.doorsNear(px, pz);
      if (doors.length && !high && rand() < 0.3) {
        const d = doors[Math.floor(rand() * doors.length)];
        const r = dist(d.x, d.z, px, pz);
        if (r > 10 && !this.list.some((q) => !q.dead && dist(q.x, q.z, d.x, d.z) < 1.2)) {
          const p = this.spawnCiv(d.x + d.nx * 0.4, d.z + d.nz * 0.4);
          p.heading = p.vh = Math.atan2(d.nx, d.nz) + rand.range(-0.5, 0.5);
          p.state = 'wander'; p.timer = rand.range(2, 5); p.doorCd = 20; p.fromDoor = true;
        }
      }
      for (let k = alive < target * 0.6 && !high ? 3 : 1; k > 0; k--) {
        if (performance.now() - t0 > SPAWN_MS) { this.spawnCd = 0; break; }
        const s = this.findSpawn(px, pz, 20, 95);
        if (!s) continue;
        const p = this.spawnCiv(s.x, s.z);
        if (!high && !p.jogger && rand() < (night > 0.5 ? 0.4 : 0.3)) this.spawnGroup(p);
      }
    }
    // Past 100 m a passer-by leaves as soon as nobody can see it go (out of
    // the view, or behind a building: a few sight lines per frame), so the
    // crowd is not spent on people far behind or frozen out of reach.
    const cam = g.camera.position, cfx = -Math.sin(g.cam.yaw), cfz = -Math.cos(g.cam.yaw);
    let los = 4;
    // The vehicles fast enough to knock someone over, once for everybody
    // (most of the city's are parked).
    const fast = this.fast || (this.fast = []);
    fast.length = 0;
    // (asleep cars stand still: only the awake ones, as of last frame)
    // (and the ones rolling at a walk, for bodyContacts.js: no one is
    // knocked over by those, but they push, and they go over bodies)
    const slow = this.slow || (this.slow = []);
    slow.length = 0;
    for (const v of g.awake || g.vehicles) {
      if (v.removed) continue;
      const s2 = v.vx * v.vx + v.vz * v.vz;
      if (s2 >= 12.25) fast.push(v);
      else if (s2 >= 0.09 && !v.isBoat) slow.push(v);
    }
    // (and for the people themselves, a tram on the move: knocked down by
    // it, diving out of its way; the other users of the list want cars)
    let fp = fast;
    if (g.tram && g.tram.mods.length) { fp = this.fastP || (this.fastP = []); fp.length = 0; for (const v of fast) fp.push(v); g.tram.fastList(fp); if (fp.length === fast.length) fp = fast; }
    this.fastPeople = fp;
    // The bodies lying in the street, for the cars' wheels (carDynamics.js
    // overBodies): a line from the head down past the feet.
    this.lying();
    if (g.puddles.sheets.size && !g.interior) this.splashes();
    if (this.hidden.length && !g.interior && (this.unhideT = (this.unhideT || 0) - dt) <= 0) { this.unhideT = 0.5; this.unhide(); }
    if (!g.interior && g.traffic.sirens && g.traffic.sirens.length && (this.sirenT = (this.sirenT || 0) - dt) <= 0) { this.sirenT = 0.5; this.sirenLook(); }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (p.removed) { this.list.splice(i, 1); continue; }
      if (p.managed) continue; // driven by the shop interiors
      const d = dist(p.x, p.z, px, pz);
      let tooFar = d > 150 && !p.persistent && !p.inVehicle;
      if (!tooFar && d > 100 && !p.persistent && !p.inVehicle && !p.cop && !p.dead) {
        const dx = p.x - cam.x, dz = p.z - cam.z;
        if ((dx * cfx + dz * cfz) < 0.45 * Math.hypot(dx, dz)) tooFar = true;
        else if (los > 0) { los--; tooFar = !g.grid.lineOfSight(cam.x, cam.z, p.x, p.z); }
      }
      const oldBody = p.dead && p.deadTime > 40 && d > 30 && !p.rescue;
      if (tooFar || oldBody) { p.remove(); this.list.splice(i, 1); continue; }
      if (d > 120 && !p.cop && !p.persistent) { if (p.inVehicle) p.sync(); continue; } // freeze far ones
      p.update(dt);
    }
    this.jostle(dt);
    // Buses at a stop: those waiting there get on, one or two get off.
    this.busT = (this.busT || 0) - dt;
    if (this.busT <= 0) {
      this.busT = 0.5;
      for (const v of g.vehicles) {
        const ai = v.ai;
        if (!v.def.bus || !ai || !ai.stopAt || ai.dwellT <= 0 || dist(v.x, v.z, px, pz) > 100) continue;
        const c = Math.cos(v.heading), sn = Math.sin(v.heading);
        const lx = -(v.halfW + 0.35), lz = v.halfL - 1.1; // front door, kerb side
        const door = { x: v.x + lx * c + lz * sn, z: v.z - lx * sn + lz * c };
        const stop = ai.stopAt;
        if (ai.served !== stop) {
          ai.served = stop;
          const n = rand() < 0.6 ? 1 + Math.floor(rand() * 2) : 0;
          for (let k = 0; k < n; k++) {
            const p = this.spawnCiv(door.x + rand.range(-0.4, 0.4), door.z + rand.range(-0.4, 0.4), {});
            p.heading = Math.atan2(stop.x - door.x, stop.z - door.z) + rand.range(-0.8, 0.8);
            p.timer = rand.range(3, 7); p.xingT = 10;
          }
        }
        for (const p of this.list) {
          if (p.dead || p.cop || p.persistent || p.inVehicle || p.removed || p.state === 'board' || !CALM.has(p.state)) continue;
          if (p.boardRoll === stop || dist(p.x, p.z, stop.x, stop.z) > 6) continue;
          p.boardRoll = stop;
          if (rand() < 0.75) { p.releaseActivity(); p.state = 'board'; p.bus = v; p.door = door; p.timer = 12; }
        }
      }
    }
    // Keep pedestrians out of each other a bit (cheap pairwise on near ones).
    const near = this.nearBuf || (this.nearBuf = []);
    near.length = 0;
    for (const p of this.list) if (!p.dead && !p.inVehicle && p.state !== 'sit' && Math.abs(p.x - px) < 40 && Math.abs(p.z - pz) < 40) near.push(p);
    for (let i = 0; i < near.length; i++) {
      for (let j = i + 1; j < near.length; j++) {
        const a = near[i], b = near[j];
        const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        const r = a.couple === b ? 0.36 : 0.7; // (a couple: hand in hand, kissing)
        if (d2 > r * r || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (r - d) / 2;
        const nx = dx / d, nz = dz / d;
        if (!g.grid.blocked(a.x - nx * push, a.z - nz * push)) { a.x -= nx * push; a.z -= nz * push; }
        if (!g.grid.blocked(b.x + nx * push, b.z + nz * push)) { b.x += nx * push; b.z += nz * push; }
      }
    }
    void clamp;
  }

  nearestTo(x, z, maxD, filter = () => true) {
    let best = null, bd = maxD;
    for (const p of this.list) {
      if (p.inVehicle || !filter(p)) continue;
      const d = dist(p.x, p.z, x, z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
}
