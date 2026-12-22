// Nicolito, the player: on foot (walk, sprint, jump, aim, punch, shoot),
// stealing and driving cars, traboules, and the third-person camera.

import * as THREE from 'three';
import { Humanoid, PLAYER_OUTFIT } from './humanoid.js';
import { Grid, T } from '../world/grid.js';
import { WATER_Y, riverAt } from '../world/riverScene.js';
import { WEAPONS, WEAPON_ORDER, gunKind } from '../systems/weapons.js';
import { clipOf } from '../systems/gunMods.js';
import { clamp, dampAngle, wrapAngle, dist, lerp, rand } from '../util.js';
import { makeRagdoll } from '../systems/ragdoll.js';
import { stepMotion, leanPose } from './locomotion.js';
import { GetUp } from '../systems/getup.js';
import { reliefAt, reliefPull } from '../world/relief.js';
const _pull = [0, 0], _reach = [0, 0];
import { leaveCar } from '../systems/roadRage.js';
import { rageBrain } from '../systems/roadRage.js';
import { Vehicle } from './vehicle.js';
import { Stains } from './stains.js';
import { escapeKind, startEscape, updateEscape } from '../systems/windowEscape.js';
import { firstTime } from '../ui/controls.js';
import { bowl } from '../systems/bodyContacts.js';

const _seat = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);

// (hotwiring: brakes on, nothing else)
const HOLD = { throttle: 0, steer: 0, handbrake: true, sprint: false, burnout: false };
const _hw = new THREE.Vector3();
const SEAT0 = { x: -0.37, y: 0.55, z: -0.1 }; // (a car built without seat points: about the driver's place)

// (an act that lets the rest of the frame go on; one that gives way)
const GO = { go: true }, WEAK = { weak: true };
// « monter dans la berline », « sortir le conducteur… »
const boardText = (v) => {
  if (v.driver && v.driver !== 'player') return 'sortir le conducteur et voler la voiture';
  const n = v.def.name === 'Police' ? 'voiture de police' : v.def.name.charAt(0).toLowerCase() + v.def.name.slice(1);
  const art = /^[aeiou]/.test(n) ? 'l’' : /^(berline|citadine|benne|dépanneuse|moto|sportive|trottinette|voiture)/.test(n) ? 'la ' : 'le ';
  return `monter ${v.def.bike ? 'sur' : 'dans'} ${art}${n}`;
};

export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.h = new Humanoid(PLAYER_OUTFIT);
    game.scene.add(this.h.root);
    this.stains = new Stains(this);
    this.x = x; this.z = z; this.y = 0; this.vy = 0;
    this.heading = 0;
    this.speed = 0;
    this.vx = 0; this.vz = 0;
    this.radius = 0.35;
    this.health = 100;
    this.armor = 0;
    this.stamina = 1;
    this.vehicle = null;
    this.lastVehicle = null;
    this.seatIdx = 0; // (1: beside Jo, who drives)
    this.weapon = 'fists';
    this.ammo = {}; // id -> {clip, reserve}
    this.dead = false;
    this.rag = null; // ragdoll while wasted
    this.punchT = 0;
    this.offers = []; // what the keys would do here (updateOnFoot)
    this.driveAim = null; // aim angle from the vehicle's heading while shooting from it
    this.hoseAim = false; // working a fire engine's roof monitor (systems/fireHose.js)
    this.shotT = 0;
    this.hidden = false;
    this.traboule = 0;
    this.hurtFlash = 0;
  }

  // (soft: a find that does not fit on him is left, false; otherwise a
  // full slot pushes another gun out to the boot or the hideout:
  // systems/armory.js)
  giveWeapon(id, rounds, soft = false) {
    const w = WEAPONS[id], A = this.game.armory, fresh = !this.ammo[id];
    if (fresh && soft && A && !A.room(id)) return false;
    if (!this.ammo[id]) this.ammo[id] = { clip: 0, reserve: 0 };
    if (w.melee) { if (this.weapon === 'fists') this.weapon = id; if (fresh && A) A.added(id); return true; }
    this.ammo[id].reserve += rounds;
    if (this.ammo[id].clip === 0) {
      const take = Math.min(clipOf(id, this.ammo[id]), this.ammo[id].reserve);
      this.ammo[id].clip += take; this.ammo[id].reserve -= take;
    }
    if (this.weapon === 'fists') this.weapon = id;
    if (fresh && A) A.added(id);
    return true;
  }

  hasWeapon(id) { return id === 'fists' || !!this.ammo[id]; }

  // What he has on him, in the order of the wheel (its digits too).
  carriedWeapons() { return WEAPON_ORDER.filter((id) => this.hasWeapon(id)); }

  // Another weapon in hand. (Not while a grenade burns in it.)
  selectWeapon(id) {
    const g = this.game;
    if (!this.hasWeapon(id) || id === this.weapon || (g.combat && g.combat.cook)) return false;
    this.weapon = id;
    this.drivePrev = null;
    g.weapons.switched();
    g.audio.click();
    return true;
  }

  // Taking aim at the wheel with a long gun, a club or bare hands: the
  // one-handed one he carries comes out, and goes back when he gets down.
  driveGun(v) {
    const now = this.weapon;
    if (!this.game.input.aiming() || now === 'pistol' || now === 'smg' || now === 'c4' || v.monitor) return now;
    const id = ['smg', 'pistol'].find((k) => this.hasWeapon(k) && (!this.ammo[k] || this.ammo[k].clip + this.ammo[k].reserve > 0));
    if (id && this.selectWeapon(id)) this.drivePrev = now;
    return this.weapon;
  }

  cycleWeapon(dir) {
    const owned = this.carriedWeapons();
    this.selectWeapon(owned[(owned.indexOf(this.weapon) + dir + owned.length) % owned.length]);
  }

  // A punch or a club thrown at him: the guard, facing it, takes most of
  // it, staggers the attacker and opens a counter (the next blow floors).
  takeBlow(amount, from) {
    const g = this.game;
    if (this.guard && from && !this.vehicle) {
      const a = Math.atan2(from.x - this.x, from.z - this.z);
      if (Math.abs(wrapAngle(a - this.heading)) < 1.2) {
        this.hurt(amount * 0.2);
        from.stunT = 0.7;
        g.audio.punch(); g.audio.noiseBurst(0.05, 1800, 0.2);
        g.weapons.combo = 2; g.weapons.comboT = g.time;
        this.h.flinch(Math.sin(a + Math.PI), Math.cos(a + Math.PI), 0.3, 'chest', this.heading);
        return false;
      }
    }
    this.hitDir = { x: this.x - from.x, z: this.z - from.z };
    this.hitY = 1.2 + Math.random() * 0.45; // (the face or the chest)
    this.hurt(amount);
    return true;
  }

  hurt(amount) {
    if (this.sit) this.stopSit();
    if (this.dead || this.game.god) return;
    if (this.armor > 0) {
      const a = Math.min(this.armor, amount * 0.7);
      this.armor -= a;
      amount -= a;
    }
    this.health -= amount;
    this.hurtFlash = 0.35;
    if (amount >= 5) this.game.audio.vocal(this.health <= 0 ? 'scream' : 'hurt', false, this.x, this.z, 0.8, this);
    this.sinceHurt = 0;
    // The body takes the blow.
    const d = this.hitDir;
    // (and the clothes show it: where it struck, or a cut on the forehead
    // after a bad crash or fall)
    if (this.hitPoint) this.stains.wound(this.hitPoint, amount);
    else if (d && this.hitY > 0 && amount > 8) {
      const l = Math.hypot(d.x, d.z) || 1;
      this.stains.wound(new THREE.Vector3(this.x - d.x / l * 0.14, (this.y || 0) + this.hitY, this.z - d.z / l * 0.14), amount);
    } else if (!d && amount >= 18 && !this.burnT) this.stains.headCut();
    this.hitPoint = null;
    if (d && this.hitY < 0.85 && amount > 4) this.legT = 18 + Math.random() * 12;
    if (d) { const l = Math.hypot(d.x, d.z) || 1; this.h.flinch(d.x / l, d.z / l, Math.min(1, 0.3 + amount / 25), this.hitY > 1.55 ? 'head' : 'chest', this.heading); }
    this.hitDir = null;
    if (this.health <= 0) { this.health = 0; this.game.wasted(); }
  }

  // ---- Wresting a gun away -------------------------------------------------
  // Up against an armed man with bare hands (or a blade): both hands on his
  // gun, a short struggle (a shot may go off), then the gun is his, or the
  // other one tears free and hits back. Odds: better from the side or
  // behind, worse against a cop, worse still against the SWAT.
  startWrest(p) {
    const g = this.game;
    const ux = this.x - p.x, uz = this.z - p.z, l = Math.hypot(ux, uz) || 1;
    const facing = Math.sin(p.heading) * ux / l + Math.cos(p.heading) * uz / l;
    const fit = (g.stats.fitness || 0) / 100;
    let odds = 0.58 + 0.25 * fit;
    odds *= facing > 0.5 ? 0.78 : 1.3;
    if (p.swat) odds *= 0.55; else if (p.cop) odds *= 0.82;
    if (p.disarmT > 0 || p.stunT > 0) odds = 0.95;
    this.wrest = { p, t: 0, dur: 0.95, ok: rand() < Math.min(0.92, odds), bang: rand() < 0.35 };
    p.wrestT = 1.05; p.wrestBy = this;
    this.speed = 0; this.vx = this.vz = 0;
    if (g.speech) g.speech.say(p, p.cop ? 'copShout' : 'grabbed', { cd: 1, force: true });
    g.audio.noiseBurst(0.1, 600, 0.25);
    if (p.cop) g.police.crime(2, this.x, this.z, 'assault');
  }

  updateWrest(dt) {
    const g = this.game, W = this.wrest, p = W.p;
    if (p.removed || p.dead || p.rag || p.fly || this.rag || this.dead || this.vehicle) { p.wrestT = 0; this.wrest = null; return; }
    W.t += dt;
    // Face to face, an arm's length apart, swaying as they pull.
    const ux = this.x - p.x, uz = this.z - p.z, l = Math.hypot(ux, uz) || 1;
    const sway = Math.sin(W.t * 13) * 0.05;
    const k = Math.min(1, dt * 10);
    const tx = p.x + (ux / l) * 0.72 + (-uz / l) * sway, tz = p.z + (uz / l) * 0.72 + (ux / l) * sway;
    if (g.grid.walkable(tx, tz)) { this.x += (tx - this.x) * k; this.z += (tz - this.z) * k; }
    this.heading = Math.atan2(p.x - this.x, p.z - this.z);
    p.heading = Math.atan2(this.x - p.x, this.z - p.z);
    this.speed = 0; this.vx = this.vz = 0;
    this.h.gun.visible = false;
    this.h.animate(dt, 0, 'wrest', 0);
    // (the gun goes off between them)
    if (W.bang && W.t > 0.45) { W.bang = false; g.weapons.npcShoot(p, this, 0); if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.15); }
    if (W.t < W.dur) return;
    this.wrest = null;
    p.wrestT = 0; p.wrestBy = null;
    const nx = (p.x - this.x) / l, nz = (p.z - this.z) / l; // from him to the other
    if (W.ok) {
      const wpn = p.swat ? 'rifle' : p.gunSound && WEAPONS[p.gunSound] && !WEAPONS[p.gunSound].melee ? p.gunSound : 'pistol';
      const prev = this.weapon;
      this.giveWeapon(wpn, wpn === 'rifle' ? 30 : wpn === 'shotgun' ? 6 : wpn === 'smg' ? 32 : 12);
      this.weapon = wpn;
      if (prev !== wpn) this.h.setGun(gunKind(this, WEAPONS[wpn]));
      p.h.gun.visible = false;
      p.droppedGun = null;
      p.disarmT = p.cop ? rand.range(10, 15) : rand.range(20, 30);
      p.shove = { x: nx * 3, z: nz * 3 };
      p.h.flinch(nx, nz, 0.9, 'chest', p.vh ?? p.heading);
      if (g.speech) g.speech.say(p, 'disarmed', { cd: 1, force: true });
      if (!p.cop && !p.brain) { p.state = 'flee'; p.threat = { x: this.x, z: this.z }; p.timer = rand.range(6, 10); }
      g.hud.toast(`Arme arrachée : ${WEAPONS[wpn].name}`);
      g.audio.tone(700, 0.06, 0.06, 'square');
      g.stats.gunGrabs = (g.stats.gunGrabs || 0) + 1;
    } else {
      // He tears free: a blow with the gun, or a shove to the ground.
      p.shootCd = 0.25;
      if (rand() < 0.4 && this.knockDown({ x: -nx * 2.4, y: 0.4, z: -nz * 2.4 }, 0.6)) this.hurt(4);
      else { this.hitDir = { x: -nx, z: -nz }; this.hitY = 1.6; this.hurt(9); }
      g.audio.punch && g.audio.punch();
      if (g.speech) g.speech.say(p, p.cop ? 'copShout' : 'grabFail', { cd: 1, force: true });
    }
  }

  // ---- Human shield --------------------------------------------------------
  canShield(p) {
    const w = WEAPONS[this.weapon];
    return !!p && !p.dead && !p.rag && !p.fly && !p.getup && !p.inVehicle && !p.managed && !p.persistent && !p.bench &&
      !w.melee && !w.gun && !this.vehicle && !this.roll && !this.game.cover.active && dist(p.x, p.z, this.x, this.z) < 2.2;
  }

  // The one aimed at, or (too close for the crosshair, which is off the
  // shoulder) the nearest within reach in front.
  shieldCandidate() {
    const t = this.aimTarget;
    if (t && t.kind === 'ped' && this.canShield(t.target)) return t.target;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let best = null, bd = 1.9;
    for (const p of this.game.peds.list) {
      if (Math.abs(p.x - this.x) > 2 || Math.abs(p.z - this.z) > 2) continue;
      const d = dist(p.x, p.z, this.x, this.z);
      if (d >= bd || ((p.x - this.x) * fx + (p.z - this.z) * fz) < d * 0.6 || !this.canShield(p)) continue;
      bd = d; best = p;
    }
    return best;
  }

  takeShield(p) {
    const g = this.game;
    this.shield = { ped: p, t: 0 };
    p.hostage = true; p.releaseActivity && p.releaseActivity();
    p.state = 'hostage'; p.brain = null; p.speed = 0;
    g.audio.punch && g.audio.punch();
    if (g.speech) g.speech.say(p, 'hostage', { cd: 3 });
    g.police.crime(2, this.x, this.z, 'hostage');
  }

  releaseShield(shove = true) {
    const sh = this.shield; if (!sh) return;
    this.shield = null; this.h.shield = false;
    const p = sh.ped;
    p.hostage = false;
    if (p.dead || p.removed) return;
    p.state = 'flee'; p.threat = { x: this.x, z: this.z }; p.timer = 10;
    if (shove) p.shove = { x: Math.sin(this.heading) * 2.2, z: Math.cos(this.heading) * 2.2 };
  }

  // The hostage kept tight in front, facing the same way, carried along.
  holdShield(dt) {
    const g = this.game, sh = this.shield, p = sh.ped;
    const w = WEAPONS[this.weapon];
    if (p.dead || p.removed || p.rag || p.fly || this.vehicle || this.rag || this.dead || g.interior || w.melee || w.gun || this.swim) { this.releaseShield(false); return; }
    sh.t += dt;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    // (eased in over the grab, from where they stood)
    const k = Math.min(1, sh.t * 6);
    p.x += (this.x + fx * 0.42 - p.x) * k; p.z += (this.z + fz * 0.42 - p.z) * k;
    p.heading = p.vh = this.heading;
    this.h.shield = true;
  }

  muzzlePoint() {
    const v = this.vehicle;
    if (v && this.driveAim !== null) {
      // Out of the window (or over the bars) on the side he aims.
      const a = v.heading + this.driveAim, r = v.halfW + 0.3;
      return new THREE.Vector3(v.x + Math.sin(a) * r, (v.y || 0) + (v.def.bike ? 1.35 : 1.2), v.z + Math.cos(a) * r);
    }
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -Math.cos(this.heading), rz = Math.sin(this.heading);
    // (lying down: the gun out in front of the head, a hand's width off the ground)
    if (this.prone) return new THREE.Vector3(this.x + fx * 1.35 + rx * 0.08, this.y + 0.42, this.z + fz * 1.35 + rz * 0.08);
    return new THREE.Vector3(this.x + fx * 0.75 + rx * 0.3, this.y + 1.45, this.z + fz * 0.75 + rz * 0.3);
  }

  // Space while running at a bench, a bin, a concrete block or a parked
  // car's bonnet: over it in one move (a hand on it, legs swung across).
  // The top of a car under (x, z): the roof over the cabin, the bonnet and
  // boot lower; vans and buses flat. Null when no car is there.
  carTopAt(x, z, pad = -0.05) {
    for (const v of this.game.vehicles) {
      if (v.isBoat || v.def.bike || v.burnTimer > 0 || v === this.vehicle || Math.abs(v.x - x) > 7 || Math.abs(v.z - z) > 7) continue;
      if (!v.contains(x, z, pad)) continue;
      const lz = (x - v.x) * v.fwdX + (z - v.z) * v.fwdZ;
      const top = v.def.van || v.def.bus || Math.abs(lz) < v.halfL * 0.3 ? v.def.hgt : v.def.hgt * 0.7;
      return { v, y: (v.y || 0) + top - 0.02 };
    }
    return null;
  }

  // Walking into a car and jumping: up onto it (hands on, a knee up),
  // to stand on the bonnet or the roof. Held in the car's own frame, so it
  // works on one that moves.
  tryClimbCar() {
    const g = this.game;
    if (g.interior || this.speed > 3.3 || this.props || this.onCar) return false;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    for (const v of g.vehicles) {
      if (v.isBoat || v.def.bike || v.def.bus || v.burnTimer > 0 || v.def.hgt > 2.6 || Math.abs(v.x - this.x) > 5 || Math.abs(v.z - this.z) > 5) continue;
      if (![0.45, 0.75, 1.05].some((s) => v.contains(this.x + fx * s, this.z + fz * s, 0.05))) continue;
      let at = null;
      for (const s of [1.0, 1.25, 0.8, 1.5]) { const t = this.carTopAt(this.x + fx * s, this.z + fz * s, -0.25); if (t && t.v === v) { at = { x: this.x + fx * s, z: this.z + fz * s, y: t.y }; break; } }
      if (!at || at.y - (v.y || 0) > (v.def.van ? 2.4 : 1.7)) return false;
      const c = Math.cos(v.heading), s = Math.sin(v.heading);
      const loc = (x, z) => ({ x: (x - v.x) * c - (z - v.z) * s, z: (x - v.x) * s + (z - v.z) * c });
      this.climbCar = { v, t: 0, dur: v.def.van ? 1.0 : 0.75, a: loc(this.x, this.z), b: loc(at.x, at.z), top: at.y - (v.y || 0), h0: this.heading - v.heading };
      this.vx = this.vz = 0; this.speed = 0;
      g.audio.tone(140, 0.08, 0.05, 'triangle'); // (hands on the metal)
      return true;
    }
    return false;
  }

  updateClimbCar(dt) {
    const C = this.climbCar, v = C.v;
    if (v.removed) { this.climbCar = null; return; }
    C.t += dt;
    const k = Math.min(1, C.t / C.dur), e = k * k * (3 - 2 * k);
    const lx = C.a.x + (C.b.x - C.a.x) * e, lz = C.a.z + (C.b.z - C.a.z) * e;
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    this.x = v.x + lx * c + lz * s; this.z = v.z - lx * s + lz * c;
    this.y = (v.y || 0) + C.top * Math.min(1, k * 1.5) + Math.sin(Math.PI * k) * 0.12;
    this.heading = v.heading + C.h0;
    this.h.gun.visible = false;
    this.h.animate(dt, 0.5, 'vault', k * 0.6);
    this.h.root.position.set(this.x, this.y, this.z);
    leanPose(this.h.root, this.heading, null);
    if (k < 1) return;
    this.climbCar = null; this.vy = 0;
    this.h.land = { t: 0, k: 0.3 };
    this.mountCar(v);
  }

  // Standing on a car: carried with it (turns too), bounced off by hard
  // driving. The one at the wheel takes it badly.
  mountCar(v) {
    const g = this.game;
    this.onCar = v; this.onCarH = v.heading; this.onCarT = 0;
    if (v.ai && v.driver && v.driver !== 'player' && !v.driver.dead && !v.ai.roofed) {
      v.ai.roofed = true;
      const d = v.driver;
      if (v.police) g.police.crime(1, v.x, v.z, 'vandalism');
      else if (v.speed < 1 && d.bold && !(d.outfit && d.outfit.female) && !v.crew?.length && rand() < 0.5) { if (leaveCar(g, v, 'rage')) v.parked = true; }
      else { v.ai.mode = 'panic'; v.ai.cruise = Math.max(v.ai.cruise, 13); if (g.speech) { d.x = v.x; d.z = v.z; g.speech.say(d, 'roofDriver', { force: true, cd: 3 }); } }
    } else if (!v.driver && !v.ai && rand() < 0.5) g.startAlarm(v, 0.7);
    g.peds.spectate(v.x, v.z, 30, 3, 5); // (a man up on a car: phones out)
  }

  rideCar(dt) {
    const v = this.onCar;
    if (!v || v.removed) { this.onCar = null; return; }
    // Carried: the car's travel, and its turn about its centre.
    const dh = wrapAngle(v.heading - this.onCarH);
    this.onCarH = v.heading;
    if (dh) {
      const c = Math.cos(dh), s = Math.sin(dh), lx = this.x - v.x, lz = this.z - v.z;
      this.x = v.x + lx * c + lz * s; this.z = v.z - lx * s + lz * c;
      this.heading += dh;
    }
    this.x += (v.vx || 0) * dt; this.z += (v.vz || 0) * dt;
    // Too hard a turn, brake or start, or just too fast: off he goes.
    const lat = Math.abs(v.latG || 0), lon = Math.abs(v.lonG || 0), sp = v.speed;
    const risk = Math.max(0, lat - 4) * 0.5 + Math.max(0, lon - 7) * 0.3 + Math.max(0, sp - 11) * 0.12;
    this.onCarT += dt;
    if (risk > 0 && this.onCarT > 0.8 && rand() < risk * dt * 3) {
      this.onCar = null;
      const side = (v.latG || 0) > 0 ? -1 : 1, rx = Math.cos(v.heading) * side, rz = -Math.sin(v.heading) * side;
      this.knockDown({ x: v.vx * 0.8 + rx * 1.8, y: 1.2, z: v.vz * 0.8 + rz * 1.8 }, 2 + sp * 0.1);
      this.hurt(Math.min(30, 4 + sp * 0.9));
    }
  }

  tryVault() {
    const g = this.game, grid = g.grid;
    if (g.interior || this.speed < 1.5 || this.props) return false;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let over = null, top = 0;
    // A low piece of furniture right ahead.
    for (let s = 0.5; s <= 1.3 && !over; s += 0.2) {
      const x = this.x + fx * s, z = this.z + fz * s;
      // (a bench: its own box, systems/debris.js)
      const bt = g.debris ? g.debris.footTop(x, z) : 0;
      if (bt && bt < 1.1) { over = { x, z }; top = bt; break; }
      if (grid.type(x, z) !== T.OBST) continue;
      if (!grid.low || !grid.low.has(grid.iz(z) * grid.w + grid.ix(x))) return false; // a trunk, a pedestal
      over = { x, z }; top = 0.75;
    }
    // A standing car or scooter, across its width.
    if (!over) for (const v of g.vehicles) {
      if (v.isBoat || v.speed > 1 || v.def.hgt > 1.65 || v.def.bus || this.speed < 3.3 || Math.abs(v.x - this.x) > 4 || Math.abs(v.z - this.z) > 4) continue;
      if (![0.6, 1.0, 1.4].some((s) => v.contains(this.x + fx * s, this.z + fz * s, 0.05))) continue;
      over = { x: v.x, z: v.z, v }; top = v.def.bike ? 0.85 : v.def.hgt * 0.66;
      break;
    }
    if (!over) return false;
    // Land on the far side, on free ground.
    let land = null;
    for (const d of [1.6, 2.0, 2.4, 2.8, 3.2, 3.6, 4.0]) {
      const x = this.x + fx * d, z = this.z + fz * d;
      if (Grid.blocks(grid.type(x, z)) || Grid.blocks(grid.type(x - fx * 0.45, z - fz * 0.45)) || Grid.blocks(grid.type(x + fx * 0.3, z + fz * 0.3))) continue;
      if (g.debris && (g.debris.footTop(x, z) || g.debris.footTop(x - fx * 0.45, z - fz * 0.45))) continue;
      if (over.v && over.v.contains(x, z, this.radius + 0.1)) continue;
      if (g.vehicles.some((o) => o !== over.v && Math.abs(o.x - x) < 4 && Math.abs(o.z - z) < 4 && o.contains(x, z, this.radius))) continue;
      land = { x, z }; break;
    }
    if (!land) return false;
    const d = Math.hypot(land.x - this.x, land.z - this.z);
    this.vault = { t: 0, dur: clamp(d / Math.max(4, this.speed) + 0.18, 0.4, 0.75), x0: this.x, z0: this.z, x1: land.x, z1: land.z, top: top + 0.25, speed: this.speed, car: over.v || null };
    if (over.v && !over.v.def.bike) g.audio.tone(140, 0.08, 0.05, 'triangle'); // a hand slapped on the metal
    return true;
  }

  updateVault(dt) {
    const V = this.vault;
    V.t += dt;
    const k = Math.min(1, V.t / V.dur), e = k * k * (3 - 2 * k);
    this.x = V.x0 + (V.x1 - V.x0) * e;
    this.z = V.z0 + (V.z1 - V.z0) * e;
    this.y = Math.sin(Math.PI * Math.min(1, k * 1.1)) * V.top;
    this.h.gun.visible = false;
    this.h.animate(dt, V.speed, 'vault', k);
    this.h.root.position.set(this.x, this.y, this.z);
    leanPose(this.h.root, this.heading, null);
    if (k < 1) return;
    // Down on the other side, still running.
    this.vault = null; this.y = 0; this.vy = 0;
    this.speed = V.speed * 0.85;
    this.vx = Math.sin(this.heading) * this.speed; this.vz = Math.cos(this.heading) * this.speed;
    this.h.land = { t: 0, k: 0.45 };
  }

  // The combat roll: low and fast across the ground, the body turning a
  // full somersault round its middle, still facing where it aims.
  updateRoll(dt) {
    const R = this.roll, g = this.game;
    R.t += dt;
    const k = Math.min(1, R.t / R.dur);
    const v = 5.8 * (1 - k * 0.55);
    this.vx = R.dx * v; this.vz = R.dz * v; this.speed = v;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.collide();
    this.heading = dampAngle(this.heading, g.cam.yaw + Math.PI, 12, dt);
    this.h.gun.visible = false;
    this.h.animate(dt, 0, 'tuck');
    // Round the body's middle, low down.
    const c = 0.45, u = clamp((k - 0.15) / 0.75, 0, 1), th = Math.PI * 2 * u * u * (3 - 2 * u);
    leanPose(this.h.root, this.heading, null);
    _rollQ.setFromAxisAngle(_rollA.set(R.dz, 0, -R.dx), th);
    this.h.root.quaternion.premultiply(_rollQ);
    _rollP.set(0, c, 0).applyQuaternion(_rollQ);
    this.h.root.position.set(this.x - _rollP.x, (this.y || 0) + c - _rollP.y, this.z - _rollP.z);
    if (k < 1) return;
    this.roll = null;
    this.h.land = { t: 0, k: 0.35 };
  }

  // X, tapped or held: 'tap' on the release of a short press (at once
  // when nothing else waits on the key), 'hold' after 0.55 s while wanted
  // (hands up, see updateOnFoot). Pad: the right stick pressed.
  xKey(dt, wanted) {
    const input = this.game.input, down = input.key('KeyX') || input.key('pad:KeyX');
    if (this.xBlock) { if (!down) this.xBlock = false; return null; }
    if (input.hit('KeyX')) {
      if (!wanted) return 'tap';
      this.xT = 0; this.xDown = true;
    }
    if (!this.xDown) return null;
    if (down) {
      this.xT += dt;
      if (this.xT < 0.55) return null;
      this.xDown = false; this.xBlock = true;
      return 'hold';
    }
    this.xDown = false;
    return 'tap';
  }

  // Down on the belly (GTA 6): X lies him flat, or throws him forward in a
  // dive when he sprints. Flat, he crawls, turns slowly, rolls aside
  // (Space with a side key), aims and fires lying down (steadier); he is a
  // small, low target, the hardest to spot, behind a low wall or a car the
  // bullets find the cover. X, Space or Shift with a direction: back up.
  startProne() {
    const g = this.game;
    if (this.dead || this.shield || this.y > 0.05 || this.onCar || this.caseHeld || g.props.held || (g.phone && g.phone.camera) || this.busy) return false;
    if (g.cover.active) g.cover.leave();
    const inside = !!g.interior;
    if (this.speed > 5 && !inside) {
      // Running: a dive, the run carried into the air and along the ground.
      const sp = Math.max(this.speed, 6.2);
      this.prone = { st: 'dive', t: 0, inside, vx: Math.sin(this.heading) * sp, vz: Math.cos(this.heading) * sp, vy: 3.1, sp: 0 };
      this.stamina = Math.max(0, this.stamina - 0.15);
      g.audio.tone && g.audio.tone(170, 0.1, 0.04, 'triangle');
      if (g.partner && Math.random() < 0.5) g.partner.say('joDive');
      g.stats.dives = (g.stats.dives || 0) + 1;
    } else {
      this.prone = { st: 'down', t: 0, inside, sp: 0 };
    }
    this.vy = 0; this.lean = null;
    if (!g.hud.helpLocked) g.hud.help('À plat ventre : ramper · clic droit : viser allongé · Espace + Q/D : rouler sur le côté · X : se relever');
    return true;
  }

  clearProne() {
    this.prone = null;
    this.h.body.rotation.set(0, 0, 0); this.h.body.position.set(0, 0, 0);
    this.h.proneBody = false;
    leanPose(this.h.root, this.heading, null);
  }

  // Head or feet into a wall, a car or the water (he lies 1.9 m long).
  proneBlocked(x, z, h) {
    const G = this.game.grid, fx = Math.sin(h), fz = Math.cos(h);
    for (const k of [0.75, -0.85]) {
      const t = G.type(x + fx * k, z + fz * k);
      if (Grid.blocks(t)) return true;
    }
    if (this.game.interior) return false;
    for (const v of this.game.vehicles) {
      if (Math.abs(v.x - x) > 8 || Math.abs(v.z - z) > 8 || v.removed) continue;
      if (v.contains && v.contains(x + fx * 0.75, z + fz * 0.75, 0.1)) return true;
    }
    return false;
  }

  updateProne(dt, xTap) {
    const g = this.game, input = g.input, P = this.prone;
    P.t += dt;
    this.sneak = true;
    this.vy = 0;
    const w = WEAPONS[this.weapon];
    const gun = !w.melee && !w.pour && !w.throw;
    const aiming = input.aiming() && gun;
    this.h.gun.visible = !w.melee || !!w.gun;
    this.h.setGun(gunKind(this, w));
    g.weapons.tickPending(dt);
    let anim = 'prone', k = 0, rollA = 0;
    const camYaw = g.cam.yaw;
    if (P.st === 'dive') {
      // In the air, then the belly takes the ground and slides.
      if (!P.landed) {
        P.vy -= 15 * dt;
        this.y = Math.max(0, this.y + P.vy * dt);
        this.x += P.vx * dt; this.z += P.vz * dt;
        k = clamp(P.t / 0.3, 0, 1);
        if (this.y <= 0 && P.t > 0.1) {
          P.landed = true; P.t = 0;
          this.h.land = { t: 0, k: 0.6 };
          g.cam.shake = Math.max(g.cam.shake || 0, 0.12);
          g.audio.tone && g.audio.tone(80, 0.16, 0.07, 'triangle');
          // (a puff of grit off the pavement where the chest hits)
          if (!P.inside) for (let i = 0; i < 4; i++) g.effects.puff(this.x + Math.sin(this.heading) * 0.4, 0.12, this.z + Math.cos(this.heading) * 0.4, P.vx * 0.15 + (Math.random() - 0.5) * 0.6, 0.35, P.vz * 0.15 + (Math.random() - 0.5) * 0.6, 0.25, 0.9, 0.8, 0.3);
        }
      } else {
        const sp = Math.hypot(P.vx, P.vz), ns = Math.max(0, sp - 9 * dt), f = sp > 0 ? ns / sp : 0;
        P.vx *= f; P.vz *= f;
        this.x += P.vx * dt; this.z += P.vz * dt;
        k = 1;
        if (ns <= 0.05) { P.st = 'lie'; P.t = 0; }
      }
      anim = 'proneDive';
      this.vx = P.vx; this.vz = P.vz; this.speed = Math.hypot(P.vx, P.vz);
      const px = this.x, pz = this.z;
      this.collide();
      if (Math.abs(this.x - px) + Math.abs(this.z - pz) > 1e-4) { P.vx *= 0.3; P.vz *= 0.3; }
    } else if (P.st === 'down' || P.st === 'up') {
      // Going down or getting up: still, the pose played through.
      this.vx = this.vz = this.speed = 0;
      const dur = P.st === 'down' ? 0.55 : 0.6;
      k = clamp(P.t / dur, 0, 1);
      anim = 'proneDown';
      if (P.st === 'up') k = 1 - k;
      if (aiming) this.heading = dampAngle(this.heading, camYaw + Math.PI, 3, dt);
      if (P.t >= dur) {
        if (P.st === 'up') { this.clearProne(); this.h.animate(dt, 0, 'idle'); this.h.root.position.set(this.x, this.y, this.z); return; }
        P.st = 'lie'; P.t = 0;
      }
    } else if (P.st === 'roll') {
      // Over onto the back and onto the belly again, a body width aside.
      const u = clamp(P.t / 0.55, 0, 1), e = u * u * (3 - 2 * u);
      const nx = P.x0 + P.dx * 1.05 * e, nz = P.z0 + P.dz * 1.05 * e;
      if (!this.proneBlocked(nx, nz, this.heading)) { this.x = nx; this.z = nz; } else { P.x0 = this.x - P.dx * 1.05 * e; P.z0 = this.z - P.dz * 1.05 * e; }
      this.collide();
      rollA = P.side * Math.PI * 2 * e;
      this.vx = this.vz = 0; this.speed = 0;
      if (u >= 1) { P.st = 'lie'; P.t = 0; }
    } else {
      const ax = input.axis();
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = -fz, rz = fx;
      let mx = fx * ax.y + rx * ax.x, mz = fz * ax.y + rz * ax.x;
      const ml = Math.hypot(mx, mz);
      if (xTap || (input.hit('Space') && Math.abs(ax.x) < 0.5) || (input.sprint() && ml > 0.1) || (input.hit('KeyF') && !aiming)) {
        P.st = 'up'; P.t = 0;
      } else if (input.hit('Space')) {
        // Rolling aside: to the side pressed, seen from the camera.
        const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
        const sx = -hz, sz = hx; // (his right… on screen?)
        const s = Math.sign(rx * ax.x * sx + rz * ax.x * sz) || 1;
        P.st = 'roll'; P.t = 0; P.x0 = this.x; P.z0 = this.z; P.dx = sx * s; P.dz = sz * s; P.side = -s;
        g.audio.tone && g.audio.tone(110, 0.1, 0.04, 'triangle');
      }
      let want = 0;
      if (aiming) {
        // Aiming: the body swings round on the elbows, no crawling.
        const d = wrapAngle(camYaw + Math.PI - this.heading);
        this.heading += clamp(d, -1.9 * dt, 1.9 * dt);
        anim = 'proneAim';
      } else if (ml > 0.1) {
        mx /= ml; mz /= ml;
        const dir = Math.atan2(mx, mz), d = wrapAngle(dir - this.heading);
        if (Math.abs(d) > 2.3) want = -0.42; // (backwards, feet first)
        else {
          this.heading += clamp(d, -2.0 * dt, 2.0 * dt);
          want = 0.85 * Math.max(0, Math.cos(d)) * (this.h.limp > 0.3 ? 0.6 : 1);
        }
      }
      P.sp += (want - P.sp) * Math.min(1, dt * 6);
      const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
      const nx = this.x + hx * P.sp * dt, nz = this.z + hz * P.sp * dt;
      if (Math.abs(P.sp) > 0.01 && this.proneBlocked(nx, nz, this.heading)) P.sp = 0;
      else { this.x = nx; this.z = nz; }
      this.vx = hx * P.sp; this.vz = hz * P.sp; this.speed = Math.abs(P.sp);
      this.collide();
      // A tick of the elbows on the ground, now and then, crawling.
      if (this.speed > 0.2 && (P.scuff = (P.scuff || 0) - dt) <= 0) { P.scuff = 0.55; g.audio.tone && g.audio.tone(60 + Math.random() * 30, 0.05, 0.015, 'triangle'); }
      // Guns only: fired lying down when aimed, reloaded with R.
      if (gun && (aiming || g.weapons.reloadT > 0 || input.hit('KeyR'))) g.weapons.playerFire(dt);
      if (aiming) {
        const cam = g.camera, d = new THREE.Vector3();
        cam.getWorldDirection(d);
        const o = cam.position.clone();
        o.y -= g.cam.reliefY || 0;
        const hit = g.weapons.trace(o.addScaledVector(d, 2.5), d, 25, this);
        if (hit && hit.kind === 'ped') g.peds.aimedAt(hit.target, dt);
        this.aimTarget = hit;
      } else this.aimTarget = null;
      // Lying still on the pavement a while: a passer-by worries.
      if (!P.inside && !aiming && this.speed < 0.1 && P.t > 7 && !g.police.wanted && (P.askT = (P.askT ?? 0) - dt) <= 0) {
        P.askT = 35;
        let best = null, bd = 7;
        for (const p of g.peds.list) {
          if (p.dead || p.removed || p.inVehicle || p.brain || p.cop || p.ally || p.rag) continue;
          const d = dist(p.x, p.z, this.x, this.z);
          if (d < bd) { bd = d; best = p; }
        }
        if (best && g.speech) g.speech.say(best, 'proneAsk', { cd: 30 });
      }
      if (!g.hud.helpLocked && P.t < 4) g.hud.help('À plat ventre : ramper · clic droit : viser allongé · Espace + Q/D : rouler sur le côté · X : se relever');
    }
    this.shotT = Math.max(0, this.shotT - dt);
    this.stamina = clamp(this.stamina + dt * 0.25, 0, 1);
    this.h.air = false;
    this.h.animate(dt, this.speed, anim, k);
    this.h.root.position.set(this.x, this.y, this.z);
    leanPose(this.h.root, this.heading, null);
    if (rollA) {
      // Round the long axis of the body, a little off the ground.
      const c = 0.18, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      _rollQ.setFromAxisAngle(_rollA.set(fx, 0, fz), rollA);
      this.h.root.quaternion.premultiply(_rollQ);
      _rollP.set(0, c, 0).applyQuaternion(_rollQ);
      this.h.root.position.set(this.x - _rollP.x, (this.y || 0) + c - _rollP.y, this.z - _rollP.z);
    }
  }

  // A choke hold from behind: both stand still, the victim struggles in
  // front of him, then goes limp and drops (out for a minute).
  updateChoke(dt) {
    const g = this.game, C = this.choke, p = C.p;
    C.t += dt;
    this.speed = 0; this.vx = this.vz = 0;
    if (p.dead || p.removed || p.rag || p.state !== 'choked' || this.dead) { this.choke = null; return; }
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    p.x = this.x + fx * 0.42; p.z = this.z + fz * 0.42;
    p.heading = p.vh = this.heading;
    const k = Math.min(1, C.t / C.dur);
    p.h.chokeK = k; this.h.chokeK = k;
    this.h.gun.visible = false;
    this.h.animate(dt, 0, 'choke', k);
    this.h.root.position.set(this.x, this.y, this.z);
    leanPose(this.h.root, this.heading, null);
    if (C.t > 0.3 && !C.said) { C.said = true; g.audio.noiseBurst(0.5, 300, 0.08); }
    if (k < 1) return;
    this.choke = null;
    p.state = 'wander';
    p.ko = 45 + Math.random() * 30;
    p.fly = { vx: fx * 0.4, vz: fz * 0.4, vy: 0, spin: 0.3 };
    g.police.crime(1, p.x, p.z, 'assault');
  }

  // Circle vs grid cells and vehicles.
  collide() {
    const g = this.game.grid, r = this.radius;
    for (let iter = 0; iter < 2; iter++) {
      const ix0 = Math.floor(this.x - r - g.minX), ix1 = Math.floor(this.x + r - g.minX);
      const iz0 = Math.floor(this.z - r - g.minZ), iz1 = Math.floor(this.z + r - g.minZ);
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const t = g.typeI(ix, iz);
          if (!Grid.blocks(t)) continue;
          if (t === T.OBST && this.y > 1.1) continue; // jumped over a low obstacle
          const cx0 = g.minX + ix, cz0 = g.minZ + iz;
          const nx = clamp(this.x, cx0, cx0 + 1), nz = clamp(this.z, cz0, cz0 + 1);
          let dx = this.x - nx, dz = this.z - nz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 < 1e-9) {
            // Centre inside the cell: push out through the nearest side.
            const l = this.x - cx0, rr = cx0 + 1 - this.x, u = this.z - cz0, dd = cz0 + 1 - this.z;
            const m = Math.min(l, rr, u, dd);
            if (m === l) this.x = cx0 - r; else if (m === rr) this.x = cx0 + 1 + r;
            else if (m === u) this.z = cz0 - r; else this.z = cz0 + 1 + r;
            continue;
          }
          const d = Math.sqrt(d2);
          this.x += (dx / d) * (r - d);
          this.z += (dz / d) * (r - d);
        }
      }
    }
    // The benches (their cells are free on the grid: systems/debris.js).
    if (this.game.debris && !this.game.interior) this.game.debris.footPush(this, r);
    this.collidePeds();
    for (const v of this.game.vehicles) {
      if (Math.abs(v.x - this.x) > 4 || Math.abs(v.z - this.z) > 4) continue;
      if (!v.contains(this.x, this.z, r)) continue;
      if (this.y > (v.y || 0) + v.def.hgt * 0.65 || v === this.onCar) continue; // up on it
      // Push out along the shallowest local axis.
      const c = Math.cos(-v.heading), s = Math.sin(-v.heading);
      const lx = this.x - v.x, lz = this.z - v.z;
      let px = lx * c + lz * s, pz = -lx * s + lz * c;
      // (out to the metal as it is: a crushed end or flank is nearer)
      const e = v.reach ? v.reach(px, pz, _reach) : ((_reach[0] = v.halfW), (_reach[1] = v.halfL), _reach);
      const ox = e[0] + r - Math.abs(px), oz = e[1] + r - Math.abs(pz);
      if (ox < oz) px += Math.sign(px || 1) * ox; else pz += Math.sign(pz || 1) * oz;
      this.x = v.x + px * c - pz * s;
      this.z = v.z + px * s + pz * c;
      // Hit by a moving car.
      if (v.speed > 4 && v !== this.vehicle && !(this.carHitT > 0)) {
        this.carHitT = 0.5; // one blow per impact, not one per frame of contact
        if (v.speed > 7) this.knockDown({ x: 0, y: 0, z: 0 }, 0, { vx: v.vx, vz: v.vz });
        this.hurt(v.speed * 2.2);
        this.x += v.vx * 0.06; this.z += v.vz * 0.06;
        this.game.audio.punch();
      }
    }
  }

  // People are solid: the player shoulders through a crowd (they give way
  // more than he does), and running into someone staggers them or, at a
  // sprint, knocks them down (peds.bumpedBy).
  collidePeds() {
    const g = this.game;
    if (this.y > 0.9 || this.rag || this.dead) return;
    const R = this.radius + 0.3;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.fly || p.rag || p.getup || p.hostage || p.wounded || p.ko > 0 || p.state === 'sit') continue;
      const dx = p.x - this.x, dz = p.z - this.z;
      if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
      const d = Math.hypot(dx, dz);
      if (d >= R || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d;
      const o = R - d;
      // Walking into them: they step aside more than back, so he slides by
      // (the side they were already on).
      const sp = Math.hypot(this.vx || 0, this.vz || 0);
      let ex = nx, ez = nz, tx = 0, tz = 0;
      if (sp > 0.5) {
        const ux = this.vx / sp, uz = this.vz / sp, side = Math.sign(nx * uz - nz * ux) || 1;
        tx = uz * side; tz = -ux * side; // (the way they step: he goes round the other way)
        ex = nx * 0.5 + tx * 0.85; ez = nz * 0.5 + tz * 0.85;
        const el = Math.hypot(ex, ez); ex /= el; ez /= el;
      }
      const px = p.x + ex * o * 0.7, pz = p.z + ez * o * 0.7;
      const free = !g.grid.blocked(px, pz);
      if (free) { p.x = px; p.z = pz; }
      const kb = free ? 0.3 : 1;
      this.x -= (nx * kb + tx * 0.8) * o; this.z -= (nz * kb + tz * 0.8) * o;
      // Running into them.
      const into = (this.vx || 0) * nx + (this.vz || 0) * nz;
      if (into > 2.5 && p.bumpedBy) {
        const down = p.bumpedBy(this, into, nx, nz);
        if (down !== null) {
          const k = down ? 0.55 : 0.7;
          this.speed *= k; this.vx *= k; this.vz *= k;
          if (into > 4.5 && g.audio.punch) g.audio.punch();
        }
      }
    }
  }

  // The nearest dead body lying within reach (its upper body).
  bodyNear() {
    const g = this.game;
    if (!g.bodies || !g.bodies.ready) return null;
    let best = null, bd = 1.7;
    for (const p of g.peds.list) {
      if (!p.dead || p.removed || p.inVehicle || !p.rag || p.dragBy) continue;
      const h = p.rag.headP, c = h ? { x: (p.x + h.x) / 2, z: (p.z + h.z) / 2 } : p;
      const d = dist(c.x, c.z, this.x, this.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // Dragging a body by the arms (RDR-style): walking backwards, slowly,
  // the body sliding after him; E, aiming, a blow or being hit lets go.
  startDrag(p) {
    if (!p.grabBody || !p.grabBody(this)) return;
    this.drag = { p, moved: 0, lx: p.x, lz: p.z };
    this.heading = Math.atan2(p.x - this.x, p.z - this.z);
    this.game.audio.tone && this.game.audio.tone(90, 0.12, 0.04, 'triangle');
  }

  stopDrag() {
    const D = this.drag;
    if (!D) return;
    this.drag = null;
    if (D.p && D.p.dropBody) D.p.dropBody();
  }

  // A car whose boot is right behind him (a body can go in it): parked or
  // empty, stopped, a boot that opens (not a bike, a van, a bus).
  bootCar() {
    const g = this.game;
    let best = null, bd = 1.5;
    for (const v of g.vehicles) {
      if (v.isBoat || v.dead || v.def.bike || v.def.van || v.def.bus || v.speed > 0.3 || !v.boot || v.boot.torn) continue;
      if (v.driver && v.driver !== 'player') continue;
      const dx = v.x - this.x, dz = v.z - this.z;
      if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const bx = v.x - fx * (v.halfL + 0.45), bz = v.z - fz * (v.halfL + 0.45);
      const d = dist(bx, bz, this.x, this.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  // The body heaved into the boot: lid up, the body pulled up to the sill
  // and gone, the lid slammed. Seen doing it, it is murder.
  startStow(v) {
    const g = this.game, D = this.drag;
    const b = v.boot;
    if (b) { b.hold = b.max; b.holdT = 1.6; v.doorBusy = true; }
    this.stow = { v, p: D.p, t: 0, in: false };
    this.speed = 0; this.vx = this.vz = 0;
    if (g.audio.door) g.audio.door();
  }

  updateStow(dt) {
    const g = this.game, S = this.stow, v = S.v, p = S.p;
    S.t += dt;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const bx = v.x - fx * (v.halfL - 0.25), bz = v.z - fz * (v.halfL - 0.25);
    this.heading = dampAngle(this.heading, Math.atan2(bx - this.x, bz - this.z), 8, dt);
    if (!S.in) {
      if (p.removed || v.removed || this.rag || this.dead) { this.stow = null; this.stopDrag(); return; }
      // (lifted to the sill)
      const k = Math.min(1, S.t / 0.6);
      p.pullBody(this.x + (bx - this.x) * k * 0.8, 0.6 + 0.5 * k, this.z + (bz - this.z) * k * 0.8, this.heading, 0, 0);
      if (S.t > 0.6) {
        S.in = true;
        this.drag = null;
        p.dropBody();
        g.bootBodies.stow(v, p);
        p.remove();
        g.audio.noiseBurst(0.18, 120, 0.4);
        g.stats.bodiesHidden = (g.stats.bodiesHidden || 0) + 1;
        g.hud.toast(v.bootBodies > 1 ? `Le corps rejoint les autres dans le coffre (${v.bootBodies}).` : 'Le corps est dans le coffre.');
        g.peds.bootSeen(this, v);
      }
    }
    if (S.t > 1.1 && v.boot && v.boot.hold) { v.boot.hold = 0; v.boot.holdT = 0; v.doorBusy = true; }
    if (S.t > 1.4) { this.stow = null; if (g.audio.door) g.audio.door(); }
    this.h.gun.visible = false;
    this.h.animate(dt, 0, 'lift');
    this.h.root.position.set(this.x, this.y || 0, this.z);
    leanPose(this.h.root, this.heading, null);
  }

  updateDrag(dt) {
    const g = this.game, input = g.input, D = this.drag, p = D.p;
    // (a boot right behind him: E puts the body in it)
    if ((D.bootScan = (D.bootScan || 0) - dt) <= 0) { D.bootScan = 0.2; D.boot = this.bootCar(); }
    if (D.boot && !D.boot.removed && input.hit('KeyE') && p && !p.removed && p.rag) { this.startStow(D.boot); return; }
    if (!p || p.removed || !p.dead || !p.rag || !p.rag.rag || input.hit('KeyE') || input.aiming() || input.hit('KeyF') || this.rag || this.vehicle) {
      this.stopDrag();
      return;
    }
    // Walking backwards (or sideways), face to the body.
    const ax = input.axis(), camYaw = g.cam.yaw;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = -fz, rz = fx;
    let mx = fx * ax.y + rx * ax.x, mz = fz * ax.y + rz * ax.x;
    const ml = Math.hypot(mx, mz);
    const target = ml > 0.1 ? 1.35 : 0;
    if (ml > 0.1) { mx /= ml; mz /= ml; }
    this.speed = lerp(this.speed, target, Math.min(1, dt * 5));
    this.vx = mx * this.speed; this.vz = mz * this.speed;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.collide();
    const hp = p.rag.headP || p;
    const bx = (p.x + hp.x) / 2, bz = (p.z + hp.z) / 2;
    this.heading = dampAngle(this.heading, Math.atan2(bx - this.x, bz - this.z), 8, dt);
    // The hands: low in front of him.
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    p.pullBody(this.x + hx * 0.55, 0.6, this.z + hz * 0.55, this.heading, this.vx, this.vz);
    // Too far behind (caught on something): he lets go.
    if (dist(hp.x, hp.z, this.x, this.z) > 2.6) { this.stopDrag(); return; }
    // A smear of blood behind a body that bled.
    D.moved += dist(p.x, p.z, D.lx, D.lz); D.lx = p.x; D.lz = p.z;
    if (p.pooled && p.bled !== false && D.moved > 0.7) {
      D.moved = 0;
      g.effects.splat(new THREE.Vector3(p.x, 0, p.z), _upY, rand.range(0.22, 0.38), rand.range(2, 4));
    }
    if (!g.hud.helpLocked) g.hud.help(D.boot ? 'E : mettre le corps dans le coffre' : 'E : lâcher le corps');
    this.h.gun.visible = false;
    this.h.animate(dt, this.speed, this.speed > 0.2 ? 'drag' : 'dragIdle');
    this.h.root.position.set(this.x, this.y || 0, this.z);
    leanPose(this.h.root, this.heading, null);
  }

  // The balaclava (K): witnesses and cameras do not see the face. Off and
  // out of sight, the police are looking for a masked man.
  toggleMask() {
    const g = this.game, P = g.police, on = !this.h.maskOn;
    this.h.setMask(on);
    if (on) { g.hud.toast('Cagoule enfilée : personne ne verra votre visage.'); return; }
    if (P.wanted > 0 && P.faceless && P.seen) { P.faceless = false; g.hud.toast('Cagoule retirée… sous les yeux de la police : ils ont vu votre visage !'); }
    else if (P.wanted > 0 && P.faceless) g.hud.toast('Cagoule retirée : la police cherche un homme cagoulé, à visage découvert on ne vous reconnaît que de près.');
    else g.hud.toast('Cagoule retirée.');
  }

  // What he owns and does not hold shows on him: the best long gun slung
  // across the back, the pistol in its holster (hidden in a car's seat).
  slungGear() {
    const v = this.vehicle;
    if (v && !v.def.bike) { this.h.setSlung(null, false); return; }
    const held = this.h.gun.visible ? this.weapon : null;
    let long = null;
    for (const id of ['sniper', 'rifle', 'shotgun']) if (id !== held && this.ammo[id]) { long = id === 'sniper' ? 'sniper' : 'long'; break; }
    this.h.setSlung(long, held !== 'pistol' && !!this.ammo.pistol);
  }

  // A free place on a bench or a café chair within reach (world.benches,
  // the same seats the passers-by take).
  benchNear() {
    const list = this.game.world.benches || [];
    let best = null, bd = 1.6;
    for (const b of list) {
      if (b.closed || Math.abs(b.x - this.x) > 3 || Math.abs(b.z - this.z) > 3) continue;
      for (let slot = 0; slot < (b.slots ? b.slots.length : 2); slot++) {
        if (b.seats && b.seats[slot]) continue;
        const s = seatOf(b, slot);
        const d = dist(s.x, s.z, this.x, this.z);
        if (d < bd) { bd = d; best = { b, slot, ...s }; }
      }
    }
    return best;
  }

  // Sitting down: on the seat facing out; resting there brings the
  // breath (and some health) back. E or a move gets up.
  startSit(s) {
    if (!s.b.seats) s.b.seats = s.b.slots ? s.b.slots.map(() => null) : [null, null];
    s.b.seats[s.slot] = this;
    this.sit = s; this.sitT = 0;
    this.speed = 0; this.vx = this.vz = 0;
    this.x = s.x; this.z = s.z; this.heading = s.h;
  }

  stopSit() {
    const s = this.sit;
    if (!s) return;
    if (s.b.seats && s.b.seats[s.slot] === this) s.b.seats[s.slot] = null;
    this.sit = null;
    if (!this.game.grid.blocked(s.ax, s.az)) { this.x = s.ax; this.z = s.az; }
  }

  updateSit(dt) {
    const g = this.game, input = g.input, s = this.sit;
    const ax = input.axis();
    if (input.hit('KeyE') || Math.hypot(ax.x, ax.y) > 0.3 || input.aiming() || this.rag || this.vehicle || s.b.closed || this.dead) { this.stopSit(); return; }
    this.x = s.x; this.z = s.z; this.speed = 0; this.vx = this.vz = 0;
    this.heading = dampAngle(this.heading, s.h, 10, dt);
    // (a rest on a bench: the health comes back, up to three quarters; to
    // the full with a coffee brought to the terrace, systems/waiters.js)
    this.sitT = (this.sitT || 0) + dt;
    const cap = this.coffeeT > 0 ? 100 : 75;
    if (this.health < cap && this.sinceHurt > 2) this.health = Math.min(cap, this.health + (this.coffeeT > 0 ? 4 : 2.5) * dt);
    if (!g.hud.helpLocked) g.hud.help('E : se lever');
    this.h.gun.visible = false;
    this.h.animate(dt, 0, 'sit');
    this.h.root.position.set(this.x, this.y || 0, this.z);
    leanPose(this.h.root, this.heading, null);
  }

  nearestVehicle(maxD = 3.2) {
    let best = null, bd = maxD;
    for (const v of this.game.vehicles) {
      if (v.dead) continue;
      const d = dist(v.x, v.z, this.x, this.z) - Math.min(v.halfW, v.halfL) - 0.3;
      if (d < bd && v.contains(this.x, this.z, 1.6)) { bd = d; best = v; }
    }
    return best;
  }

  // Caught: on the knees, hands on the head, a cop behind with the cuffs.
  startCuffs(cop) {
    this.surrender = false;
    // (caught again with the cuffs still on: no kneeling about this time)
    const again = !!this.cuffs;
    this.cuffs = null;
    if (this.prone) this.clearProne();
    this.cuffed = { t: again ? 1.2 : 0, cop, done: false, again, arrest: false };
    if (this.game.cover.active) this.game.cover.leave();
    if (cop && this.game.speech) this.game.speech.say(cop, 'cuffs', { force: true });
  }

  updateCuffed(dt) {
    const g = this.game, c = this.cuffed, cop = c.cop;
    // Cuffed: walked to the patrol car (systems/arrest.js).
    if (c.arrest) { g.arrest.updatePlayer(dt); return; }
    c.t += dt;
    this.vx = this.vz = 0; this.speed = 0;
    this.h.gun.visible = false;
    if (cop && !cop.dead && !cop.removed) {
      // (the cop walks round behind and kneels on the job)
      const bx = this.x - Math.sin(this.heading) * 0.7, bz = this.z - Math.cos(this.heading) * 0.7;
      const k = Math.min(1, dt * 3);
      cop.x += (bx - cop.x) * k; cop.z += (bz - cop.z) * k;
      cop.heading = cop.vh = Math.atan2(this.x - cop.x, this.z - cop.z);
      cop.speed = 0;
    }
    this.h.animate(dt, 0, 'cuffed', Math.min(1, c.t / 0.6));
    this.h.root.position.set(this.x, 0, this.z);
    leanPose(this.h.root, this.heading, null);
    // (then to the patrol car; none about: one is called and they wait for it)
    if (c.t > 2.4 && !c.done && c.t >= (c.tryAt || 0)) {
      c.tryAt = c.t + 1;
      if (g.arrest.begin(c)) c.done = true;
      else if (!g.arrest.wait(c)) { c.done = true; g.busted(); }
    }
  }

  // Loose with the cuffs on (systems/arrest.js): the hands behind the back,
  // no gun, no car, no climbing; a stumbling run. E held still, out of the
  // police's sight, picks the lock; Jo does it quicker.
  updateCuffRun(dt) {
    const g = this.game, input = g.input;
    const ax = input.axis();
    const fx = -Math.sin(g.cam.yaw), fz = -Math.cos(g.cam.yaw), rx = -fz, rz = fx;
    let mx = fx * ax.y + rx * ax.x, mz = fz * ax.y + rz * ax.x;
    const ml = Math.hypot(mx, mz);
    const sprint = input.sprint() && this.stamina > 0.05;
    let target = 0;
    if (ml > 0.1) { mx /= ml; mz /= ml; target = sprint ? 5.3 : 2.7; }
    this.stamina = clamp(this.stamina + (sprint && ml > 0.1 ? -dt * 0.16 : dt * 0.2), 0, 1);
    const limp = clamp((32 - this.health) / 20, 0, 1);
    if (limp > 0 && ml > 0.1) target = Math.min(target, 2.7 - 1.2 * limp);
    stepMotion(this, dt, ml > 0.1 ? Math.atan2(mx, mz) : null, target, null, false);
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.y = 0; this.vy = 0;
    this.collide();
    this.sneak = false;
    if ((input.hit('KeyF') || input.hit('KeyG')) && g.time > (this.cuffs.told || 0)) { this.cuffs.told = g.time + 3; g.hud.toast('Menotté : impossible de prendre un volant ou une arme.'); }
    g.arrest.pinUpdate(dt);
    if (!this.cuffs) return;
    this.h.gun.visible = false;
    this.h.animate(dt, this.speed, 'escorted');
    this.h.root.position.set(this.x, 0, this.z);
    leanPose(this.h.root, this.heading, null);
  }

  // Take a Vélo'v out of its dock: it rolls back onto the pavement, front
  // to the road, and the player gets on.
  takeVelov(it) {
    const g = this.game;
    // (towards the nearest road, off the row of docks)
    const r = g.grid.findNearest(it.x, it.z, (t) => t === T.ROAD, 14);
    const h = r ? Math.atan2(r.x - it.x, r.z - it.z) : it.ry;
    let x = it.x + Math.sin(h) * 1.3, z = it.z + Math.cos(h) * 1.3;
    const v = new Vehicle('velov', x, z, h);
    if (v.samplePoints().some((p) => g.grid.blocked(p.x, p.z))) {
      const f = g.grid.findNearest(x, z, (t) => !Grid.blocks(t), 4);
      if (!f) { g.hud.toast('Pas la place de sortir le vélo.'); return; }
      v.x = f.x; v.z = f.z;
    }
    g.debris.takeAway(it);
    v.sync();
    g.addVehicle(v);
    this.enterVehicle(v);
    g.audio.tone(1760, 0.08, 0.05, 'square'); g.audio.tone(2350, 0.1, 0.05, 'square', 0.1);
    g.hud.toast('Vélo’v décroché. Maj : pédaler en danseuse, H : sonnette.');
  }

  // F next to a car, as in GTA: walk to the door, open it, pull the driver
  // out if there is one, slide into the seat. enterVehicle() stays the
  // instant version (missions, tests).
  boardVehicle(v) {
    const g = this.game;
    if (this.boarding) return;
    // Jo at the wheel waiting (the getaway): in beside her, no carjack.
    if (v.driver && v.driver.ally && !v.driver.dead && v.driver.inVehicle === v) { this.enterPassenger(v); return; }
    if (v.locked || v.dead || v.isBoat || v.def.bike || (v.def.armored && !v.dead) || !v.seats || !v.seats.length) { this.enterVehicle(v); return; }
    if (g.cover.active) g.cover.leave();
    // The driver's door (left) unless a wall stands there.
    const a = v.doorPoint(1), b = v.doorPoint(-1);
    // (or its door jammed by a side crash)
    const side = (g.grid.blocked(a.x, a.z) || (v.doorJammed && v.doorJammed(1))) && !g.grid.blocked(b.x, b.z) && !(v.doorJammed && v.doorJammed(-1)) ? -1 : 1;
    // On the other side of the car: round the nearer bumper, not through it.
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading), fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const lat = (this.x - v.x) * rx + (this.z - v.z) * rz, along = (this.x - v.x) * fx + (this.z - v.z) * fz;
    const wps = [], off = v.halfW + 0.45, end = (along >= 0 ? 1 : -1) * (v.halfL + 0.6);
    if (lat * side < 0 && Math.abs(lat) > v.halfW * 0.5) wps.push({ lat: Math.sign(lat) * off, along: end }, { lat: side * off, along: end });
    // Parked cars are often locked: the window goes, the alarm with it.
    if (v.doorLock === undefined) v.doorLock = v.parked && !v.playerOwned && Math.random() < 0.4;
    this.boarding = { v, t: 0, phase: 'walk', side, pulled: false, wps };
  }

  updateBoarding(dt) {
    const g = this.game, input = g.input, b = this.boarding, v = b.v, h = this.h;
    b.t += dt;
    g.audio.engine(false, 0, 0);
    this.vx = this.vz = 0;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const s = v.seats[0], off = v.halfW + 0.38, fw = s.z;
    const dx = v.x + rx * off * b.side + fx * fw, dz = v.z + rz * off * b.side + fz * fw;
    const faceCar = Math.atan2(-rx * b.side, -rz * b.side);
    const cancel = () => { this.boarding = null; h.root.position.set(this.x, 0, this.z); leanPose(h.root, this.heading, null); return false; };
    if (v.dead || (input.hit('KeyF') && b.t > 0.15) || (input.aiming() && b.phase === 'walk')) return cancel();
    if (b.phase === 'walk') {
      const w = b.wps[0];
      const tx = w ? v.x + rx * w.lat + fx * w.along : dx, tz = w ? v.z + rz * w.lat + fz * w.along : dz;
      const ex = tx - this.x, ez = tz - this.z, d = Math.hypot(ex, ez);
      // The car drives off (or is pushed away): give up.
      if (v.speed > 5 || d > 12) return cancel();
      if (w && d < 0.35) b.wps.shift();
      else if (!w && (d < 0.1 || b.t > 4)) {
        b.t = 0;
        if (v.doorLock && !v.windowGone(b.side)) b.phase = 'smash';
        else { b.phase = 'open'; g.audio.door(); v.openDoor(b.side, true, 5); }
      }
      else {
        const sp = w ? 3.6 : d > 2.2 ? 5.2 : Math.max(2.4, d * 3);
        this.heading = dampAngle(this.heading, Math.atan2(ex, ez), 14, dt);
        const st = Math.min(d, sp * dt);
        this.x += ex / d * st; this.z += ez / d * st; this.speed = sp;
        h.animate(dt, sp, sp > 4.5 ? 'run' : 'walk');
      }
    } else {
      this.x = dx; this.z = dz; this.speed = 0;
    }
    if (b.phase === 'smash') {
      // Locked: an elbow through the side window, then the door from inside.
      this.heading = dampAngle(this.heading, faceCar, 14, dt);
      h.animate(dt, 0, 'punch', clamp(b.t / 0.5, 0, 1));
      if (b.t > 0.28 && !b.broke) {
        b.broke = true;
        // (the shatter sounds and throws the cubes; vans without doors crack)
        if (!v.smashWindow(v.door(b.side, true)) || !v.doors.length) g.audio.glass();
        v.doorLock = false;
        g.effects.sparks(new THREE.Vector3(dx - rx * b.side * 0.3, (v.y || 0) + v.def.hgt * 0.75, dz - rz * b.side * 0.3), 0xd8ecff, 12);
        g.startAlarm(v, 1, 22);
        g.peds.spectate(v.x, v.z, 30, 2, 5);
      }
      if (b.t > 0.7) { b.phase = 'open'; b.t = 0; g.audio.door(); v.openDoor(b.side, true, 5); }
    }
    if (b.phase === 'open') {
      // Hand on the handle, the door swings: a driver gets yanked out.
      this.heading = dampAngle(this.heading, faceCar, 14, dt);
      h.animate(dt, 0, 'idle');
      if (b.t > 0.3) { b.phase = v.driver && v.driver !== 'player' ? 'pull' : 'in'; b.t = 0; }
    }
    if (b.phase === 'pull') {
      this.heading = dampAngle(this.heading, faceCar, 14, dt);
      h.animate(dt, 0, 'punch', clamp(b.t / 0.55, 0, 1));
      if (b.t > 0.22 && !b.pulled) { b.pulled = true; this.pullDriver(v, b.side); }
      if (b.t > 0.6) { b.phase = 'in'; b.t = 0; }
    }
    if (b.phase === 'in') {
      // Duck in and sit: from the door to the seat, turning to face the road.
      const k = clamp(b.t / 0.45, 0, 1), e = k * k * (3 - 2 * k);
      v.chassis.updateWorldMatrix(true, false);
      v.chassis.localToWorld(_seat.set(s.x, s.y - 0.5 * h.root.scale.y, s.z));
      if (h.root.parent !== g.scene) g.scene.add(h.root);
      h.root.position.set(lerp(dx, _seat.x, e), lerp(0, _seat.y, e), lerp(dz, _seat.z, e));
      h.root.rotation.set(0, lerp(faceCar, faceCar + wrapAngle(v.heading - faceCar), e), 0);
      h.steer = 0; h.latG = h.lonG = 0; h.driveAim = null;
      h.animate(dt, 0, e > 0.35 ? 'drive' : 'idle');
      if (k >= 1) {
        this.boarding = null;
        this.enterVehicle(v);
        v.openDoor(b.side, true, 0.15); // (pulled shut once seated)
        if (v.ai) v.ai = null;
        return true;
      }
      return true;
    }
    h.root.position.set(this.x, 0, this.z);
    leanPose(h.root, this.heading, null);
    return true;
  }

  // Carjacking: the driver is dragged out by the collar and thrown down.
  pullDriver(v, side) {
    const g = this.game, d = v.driver;
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    v.driver = null; v.ai = null;
    d.inVehicle = null;
    const p = v.doorPoint(side);
    d.x = p.x - rx * side * 0.35; d.z = p.z - rz * side * 0.35;
    d.heading = Math.atan2(-rx * side, -rz * side);
    d.sync();
    d.fly = { vx: rx * side * 2.6 - Math.sin(v.heading) * 0.6, vz: rz * side * 2.6 - Math.cos(v.heading) * 0.6, vy: 0.5, spin: 2.5 };
    if (d.dead) { g.audio.punch(); return; } // (a body, dragged out and dropped)
    if (d.cop) { d.state = 'chase'; g.police.cops.push(d); }
    else if (!v.mission && !d.persistent && Math.random() < 0.3) {
      d.brain = rageBrain; d.rageT = 0; d.rageCd = 1.2;
      if (g.speech) g.speech.say(d, 'rage', { cd: 3, force: true });
    } else {
      d.state = 'flee'; d.threat = { x: this.x, z: this.z }; d.timer = 12;
      if (g.speech) g.speech.say(d, 'jacked', { cd: 3, force: true });
    }
    g.police.crime(v.police ? 3 : 1, this.x, this.z, 'carjack');
    g.stats.carjacks++;
    g.audio.punch();
  }

  // Put in a seat while still down (thrown through a windscreen, then a
  // mission or a script seats him in another car): he is up at once, or the
  // ragdoll keeps the body and the car he sits in never answers the pedals.
  standUpNow() {
    if (this.rag) { this.rag.dispose(); this.rag = null; }
    this.getup = null; this.dive = null;
    this.h.body.rotation.set(0, 0, 0); this.h.body.position.set(0, 0, 0);
  }

  // Whatever he was in the middle of (lying down, sat on a bench, holding
  // somebody, at a car's door), let go: he comes back somewhere else
  // (game.js comeBack).
  letGo() {
    if (this.prone) this.clearProne();
    if (this.sit) this.stopSit();
    if (this.shield) this.releaseShield(false);
    if (this.stow && this.stow.v) this.stow.v.doorBusy = false;
    if (this.drag) this.stopDrag();
    if (this.wrest) this.wrest.p.wrestT = 0;
    this.boarding = this.alight = this.escape = this.vault = this.roll = this.choke = this.stow = this.wrest = this.hotwire = null;
    this.busy = false; this.busyAnim = undefined; this.busyHeading = undefined; this.busyY = 0; this.busyK = 0; this.busySpeed = 0;
    this.h.root.visible = true;
  }

  // Put down somewhere else at once, through a door: a fall, a climb or a
  // swim begun on the other side (knocked over during the fade) ends there.
  // Else his body, left behind, would drag him back to where it lies.
  comeThrough() {
    if (this.dead) return;
    if (this.rag || this.getup) this.standUpNow();
    this.swim = false; this.dive = null; this.climb = null; this.vault = null;
    this.onCar = null; this.climbCar = null;
  }

  // In the passenger seat, Jo driving (systems/partner.js: the getaway).
  enterPassenger(v) {
    const g = this.game;
    if (g.cover.active) g.cover.leave();
    if (!this.dead && (this.rag || this.getup)) this.standUpNow();
    if (this.shield) this.releaseShield(false);
    this.vehicle = v; this.seatIdx = 1;
    this.onCar = null; this.climbCar = null; this.hotwire = null;
    this.lastVehicle = v;
    v.playerOwned = true;
    if (v.openDoor && !v.def.bike) v.openDoor(-1, true, 0.15);
    g.events.emit('enterVehicle', v);
  }

  enterVehicle(v) {
    const g = this.game;
    if (g.cover.active) g.cover.leave();
    if (v.locked) { g.hud.toast('Ce véhicule est verrouillé.'); return; }
    if (v.def.armored && !v.dead) { g.hud.toast('Le fourgon blindé est verrouillé de l’intérieur.'); return; }
    if (!this.dead && (this.rag || this.getup)) this.standUpNow();
    if (v.driver && v.driver !== 'player') {
      const d = v.driver;
      // Carjacking: the driver is thrown out.
      d.inVehicle = null;
      const p = v.doorPoint(1);
      d.x = p.x; d.z = p.z;
      if (d.cop) { d.state = 'chase'; g.police.cops.push(d); }
      else { d.state = 'flee'; d.threat = { x: this.x, z: this.z }; d.timer = 12; }
      g.police.crime(v.police ? 3 : 1, this.x, this.z, 'carjack');
      g.stats.carjacks++;
    } else if (v.parked || (!v.driver && !v.playerOwned)) {
      if (v.parked && !v.playerOwned) g.police.crime(1, this.x, this.z, 'theft');
      // A parked car, no keys: the wires under the steering column first.
      if (v.parked && !v.playerOwned && !v.def.bike && !v.def.cycle && !v.isBoat && !v.mission && !v.def.armored && v.needsWire === undefined) v.needsWire = true;
    }
    if (v.crew) {
      for (const c of v.crew) {
        if (c.inVehicle === v) { c.inVehicle = null; const p = v.doorPoint(-1); c.x = p.x; c.z = p.z; c.state = 'chase'; g.police.cops.push(c); }
      }
      v.crew = [];
    }
    v.parked = false;
    v.driver = 'player';
    v.ai = null;
    v.playerOwned = true;
    if (v.police) { const i = g.police.units.indexOf(v); if (i >= 0) g.police.units.splice(i, 1); v.police = false; v.siren = false; }
    this.vehicle = v; this.onCar = null; this.climbCar = null;
    this.lastVehicle = v;
    this.hotwire = v.needsWire ? { t: v.wireT || 0, dur: v.wireDur || (v.wireDur = 2.2 + Math.random() * 1.4), sparkT: 0.4, tick: 0 } : null;
    // (cars: their own door sounds, on 'enterVehicle')
    if (v.isBoat || v.isHeli) g.audio.door();
    g.stats.cars++;
    g.events.emit('enterVehicle', v);
  }

  // Under the steering column: the panel off, two wires touched together
  // until the starter catches. The car stays put meanwhile (F gets out; the
  // work done is kept for next time).
  updateHotwire(v, dt) {
    const g = this.game, H = this.hotwire, h = this.h;
    H.t += dt;
    v.wireT = H.t;
    const done = H.t >= H.dur;
    h.hotwireK = done ? Math.max(0, (h.hotwireK || 0) - dt * 4) : Math.min(1, (h.hotwireK || 0) + dt * 5);
    if (done) {
      this.hotwire = null; v.needsWire = false;
      // (the starter cranks, the engine catches)
      g.audio.noiseBurst(0.35, 320, 0.22, 1.5); g.audio.tone(55, 0.45, 0.08, 'sawtooth', 0, 25);
      g.stats.hotwired = (g.stats.hotwired || 0) + 1;
      if (!this.wireTold) { this.wireTold = true; g.hud.toast('Contact établi aux fils : une voiture garée ne démarre pas sans ça.'); }
      return false;
    }
    if (g.input.take('KeyF') || (g.input.hit('Enter') && !g.missions.talking())) { this.exitVehicle(); return true; }
    // Nothing moves: brakes on, no throttle, the physics still running.
    v.physics(dt, HOLD, g.grid);
    g.audio.engine(false, 0, 0);
    if ((H.sparkT -= dt) <= 0) {
      H.sparkT = 0.25 + Math.random() * 0.5;
      // (a spark at the column, a crackle; the last ones make the dash lights flicker)
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), s = (v.seats && v.seats[0]) || SEAT0;
      const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
      _hw.set(v.x + fx * (s.z + 0.42) + rx * s.x, (v.y || 0) + s.y + 0.12, v.z + fz * (s.z + 0.42) + rz * s.x);
      g.effects.sparks(_hw, 0xffb060, 2, 0.2, 0.35);
      g.audio.noiseBurst(0.03, 5200, 0.1, 1.2, 'highpass');
      if (H.t > H.dur * 0.55 && (H.tick++ & 1)) g.audio.noiseBurst(0.12, 300, 0.12, 1.2);
    }
    if (!g.hud.helpLocked) g.hud.help(`Démarrage aux fils… ${Math.min(99, Math.round((H.t / H.dur) * 100))} %   (F : sortir)`);
    this.x = v.x; this.z = v.z; this.y = v.y; this.heading = v.heading; this.speed = v.speed;
    h.driveAim = null;
    v.seat(h, 0, dt);
    h.gun.visible = false;
    return true;
  }

  exitVehicle(force = false) {
    const v = this.vehicle;
    if (!v) return;
    if (this.hotwire) { this.hotwire = null; this.h.hotwireK = 0; }
    if (v.isHeli) { this.game.helis.leave(this, force); return; }
    if (v.isBoat) { this.game.river.leaveBoat(this, force); return; }
    const g = this.game;
    // A wreck on its roof or its side, or both doors jammed: out through
    // a window (systems/windowEscape.js), once it has stopped sliding.
    const esc = force ? null : escapeKind(v);
    if (esc) {
      if (v.speed > 2.5) { g.hud.toast('Attendez que la voiture s’arrête pour sortir par la fenêtre'); return; }
      if (v.siren && v.driver === 'player') v.siren = false;
      this.h.root.getWorldPosition(_seat);
      if (v.driver === 'player') v.driver = null;
      this.vehicle = null; this.seatIdx = 0;
      this.driveAim = null; this.h.driveAim = null;
      g.scene.add(this.h.root);
      g.events.emit('exitVehicle', v);
      startEscape(this, v, esc, _seat);
      return;
    }
    if (v.siren && v.driver === 'player') v.siren = false;
    // Out of a moving car: a dive out of the door and a tumble on the
    // road, the car rolling on without anyone.
    const bail = !force && !v.def.bike && v.speed > 3.5;
    const seated = !force && !bail && !v.def.bike && v.seats && v.seats.length && this.h.root.parent === v.chassis;
    if (seated) this.h.root.getWorldPosition(_seat);
    let outSide = 1;
    // (from the passenger seat: out on that side first)
    // (a door jammed by a side crash: out over the seats on the other side)
    let order = this.seatIdx === 1 && v.driver !== 'player' ? [-1, 1] : [1, -1];
    if (v.doorJammed && v.doorJammed(order[0]) && !v.doorJammed(order[1])) order = [order[1], order[0]];
    for (const side of order) {
      const p = v.doorPoint(side);
      if (!g.grid.blocked(p.x, p.z) || side === order[1]) {
        this.x = p.x; this.z = p.z; outSide = side;
        break;
      }
    }
    // The door: opened and pushed shut behind, or flung open by a dive out.
    if (!v.def.bike && !v.isBoat) { if (bail) v.flingDoor(outSide, true, 4); else v.openDoor(outSide, true, 0.7); }
    if (g.grid.blocked(this.x, this.z)) {
      const f = g.grid.findNearest(this.x, this.z, (t) => !Grid.blocks(t), 10);
      if (f) { this.x = f.x; this.z = f.z; }
    }
    this.heading = v.heading;
    if (v.driver === 'player') v.driver = null;
    this.vehicle = null; this.seatIdx = 0;
    this.driveAim = null; this.h.driveAim = null;
    g.scene.add(this.h.root);
    this.h.root.rotation.set(0, this.heading, 0);
    this.h.root.position.set(this.x, 0, this.z);
    this.h.root.visible = true;
    if (v.isBoat || v.isHeli) g.audio.door();
    g.events.emit('exitVehicle', v);
    if (bail) {
      const side = (this.x - v.x) * Math.cos(v.heading) - (this.z - v.z) * Math.sin(v.heading) >= 0 ? 1 : -1;
      const rx = Math.cos(v.heading) * side, rz = -Math.sin(v.heading) * side;
      v.coastT = 5;
      if (this.knockDown({ x: v.vx * 0.85 + rx * 1.6, y: 0.7, z: v.vz * 0.85 + rz * 1.6 }, 2 + v.speed * 0.1)) {
        g.audio.punch();
        if (v.speed > 8) this.hurt((v.speed - 8) * 1.8);
      }
    } else if (seated) {
      // Climbing out: from the seat to standing by the door.
      this.alight = { t: 0, x: _seat.x, y: _seat.y, z: _seat.z, h0: v.heading };
    }
  }

  // The few frames of getting out of a car.
  updateAlight(dt) {
    const a = this.alight, h = this.h, input = this.game.input;
    a.t += dt;
    const k = clamp(a.t / 0.42, 0, 1), e = k * k * (3 - 2 * k);
    const ax = input.axis();
    if (k >= 1 || (k > 0.6 && Math.abs(ax.x) + Math.abs(ax.y) > 0.3) || this.rag) { this.alight = null; return false; }
    this.vx = this.vz = this.speed = 0;
    this.game.audio.engine(false, 0, 0);
    h.root.position.set(lerp(a.x, this.x, e), lerp(a.y, 0, e), lerp(a.z, this.z, e));
    h.root.rotation.set(0, a.h0 + wrapAngle(this.heading - a.h0) * e, 0);
    h.animate(dt, 0, e < 0.45 ? 'drive' : 'idle');
    return true;
  }

  // Through a traboule door: fade out, cross the building, fade in.
  useTraboule(t, fromA) {
    const g = this.game;
    const to = fromA ? t.b : t.a;
    g.hud.fade(0.5, () => {
      this.x = to.x + to.nx * 1.0;
      this.z = to.z + to.nz * 1.0;
      this.heading = Math.atan2(to.nx, to.nz);
      g.cam.yaw = this.heading + Math.PI;
      this.traboule = 6; // police lose track for a while
      g.hud.toast('Traboule : vous ressortez de l’autre côté de l’immeuble.');
      g.stats.traboules++;
    });
  }

  nearTraboule() {
    for (const t of this.game.world.traboules) {
      if (dist(this.x, this.z, t.a.x, t.a.z) < 2.2) return { t, fromA: true };
      if (dist(this.x, this.z, t.b.x, t.b.z) < 2.2) return { t, fromA: false };
    }
    return null;
  }

  // Killed on foot: a ragdoll from the current pose, carried on by the run.
  startRag() {
    this.boarding = null; this.onCar = null; this.climbCar = null;
    if (this.rag) { this.rag.alive = false; return; }
    this.getup = null;
    if (this.swim || this.dive || this.climb || this.vehicle) return;
    const a = Math.random() * Math.PI * 2;
    this.rag = makeRagdoll(this.game, this.h, { x: (this.vx || 0) * 0.8 + Math.sin(a) * 0.9, y: 0.3, z: (this.vz || 0) * 0.8 + Math.cos(a) * 0.9 }, 1.5 + Math.random() * 2, this.y || 0, { alive: false });
  }

  // Thrown into a river (over a quai's parapet, off a bridge, off a bike):
  // the body went in for real (physics.js water()); he comes up swimming
  // where it came down, carried on a little by the fall.
  fallInWater() {
    const g = this.game, r = this.rag;
    const vx = r.vel ? r.vel.x : 0, vz = r.vel ? r.vel.z : 0;
    this.x = r.x; this.z = r.z;
    r.dispose();
    this.rag = null; this.getup = null; this.dive = null;
    this.h.body.rotation.set(0, 0, 0); this.h.body.position.set(0, 0, 0);
    this.swim = true;
    this.vx = vx * 0.3; this.vz = vz * 0.3; this.speed = Math.hypot(this.vx, this.vz);
    if (Math.hypot(vx, vz) > 0.3) this.heading = Math.atan2(vx, vz);
    this.y = WATER_Y - 0.3;
    this.burnT = 0;
    g.stats.dunked = (g.stats.dunked || 0) + 1;
    if (g.river && !g.river.swimTip) { g.river.swimTip = true; g.hud.toast('À l’eau ! Nagez vers une échelle ou un ponton (E) pour remonter, ou montez dans un bateau (F).'); }
  }

  // On foot on ice or hoarfrost (frost.js): the change of velocity the
  // legs ask for is held to what the ground gives (mu·g), and each step
  // may slip: caught with a stagger, or down on his back. True when down.
  onIce(dt, pvx, pvz) {
    const g = this.game, fr = g.frost;
    const dvx = this.vx - pvx, dvz = this.vz - pvz, dv = Math.hypot(dvx, dvz);
    const sp0 = Math.hypot(pvx, pvz);
    let acc = dt > 0 ? dv / dt : 0;
    const F = this.ice;
    const mu = F ? F.mu : 0.8;
    if (mu < 0.5 && dv > 1e-6) {
      const aMax = mu * 9.81 * 1.15;
      if (dv > aMax * dt) {
        const k = aMax * dt / dv;
        this.vx = pvx + dvx * k; this.vz = pvz + dvz * k;
        acc = aMax;
        // (the legs can't run far ahead of the body)
        this.speed = Math.min(this.speed, Math.hypot(this.vx, this.vz) + 1.2);
      }
    }
    // (what turning and braking ask of the ground, half of it on the
    // stance foot; speeding up on ice the legs feel for it)
    const slip = fr.feet(this, Math.hypot(this.vx, this.vz), sp0 > 1.5 ? 0.5 * acc : 0, dt);
    if (slip === 2) {
      // Feet out from under him: down on his back, carried on.
      if (this.knockDown({ x: this.vx * 0.85, y: 0.25, z: this.vz * 0.85 }, -(2.6 + 0.25 * sp0))) {
        this.hurt(2 + sp0 * 0.6);
        g.audio.vocal && g.audio.vocal('hurt', false, this.x, this.z, 0.7, this);
        if (g.hud && !this.iceTold) { this.iceTold = true; g.hud.toast('Verglas : marchez à petits pas, courir sur la glace fait tomber.'); }
        return true;
      }
    } else if (slip === 1) {
      // Caught it: arms out, a lurch, a moment slower.
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      this.h.flinch(-fx, -fz, 0.7, 'legs', this.heading);
      this.speed *= 0.6;
      if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.12);
      g.audio.vocal && g.audio.vocal('oh', false, this.x, this.z, 0.5, this);
    }
    return false;
  }

  // Knocked over alive (a car, a blast): an active fall, then back up.
  knockDown(v, spin = 1, car = null) {
    if (this.rag || this.vehicle || this.swim || this.dive || this.climb || this.sky || !(this.game.bodies && this.game.bodies.ready)) return false;
    if (this.game.cover.active) this.game.cover.leave();
    this.getup = null; this.boarding = null; this.onCar = null; this.climbCar = null;
    this.rag = makeRagdoll(this.game, this.h, v, spin, this.y || 0, { alive: true });
    if (car && this.rag.struck) this.rag.struck(car.vx, car.vz);
    return true;
  }

  update(dt) {
    const g = this.game, input = g.input;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.stains.update(dt);
    this.h.lookY = 0; // (set again by gaze() when he is free to look about)
    if (this.suppress > 0) this.suppress = Math.max(0, this.suppress - dt * 1.4);
    // (off the bike and back on his feet: the helmet comes off)
    if (this.h.helmetOn && !this.vehicle && !this.rag && !this.getup) this.h.setHelmet(false);
    this.slungGear();
    if (input.hit('KeyK') && !this.dead && !this.rag && !this.cuffed) this.toggleMask();
    // Left alone for a while, the body recovers, up to half its health.
    this.sinceHurt = (this.sinceHurt || 0) + dt;
    if (!this.dead && this.sinceHurt > 6 && this.health < 50) this.health = Math.min(50, this.health + 1.5 * dt);
    this.carHitT = Math.max(0, (this.carHitT || 0) - dt);
    // (down on the belly: anything that takes the body over ends it)
    if (this.prone && (this.rag || this.dead || this.vehicle || this.swim || this.dive || this.climb || this.tramRide || this.getup || this.boarding || this.busy || this.cuffed || this.prone.inside !== !!g.interior)) this.clearProne();
    if (!this.dead && this.rag) {
      // Down: the body is the ragdoll's until it settles, then the player gets up.
      this.rag.update(dt);
      // (flying: he knocks down whoever is in his way, bodyContacts.js)
      if (this.rag.rag && !this.rag.down) bowl(g, this, this.rag, null);
      this.x = this.rag.x; this.z = this.rag.z;
      this.h.animState = 'ragdoll';
      this.h.touch();
      this.vx = this.vz = this.speed = 0;
      if (this.rag.inWater) { this.fallInWater(); return; }
      if (this.rag.asleep && this.rag.wet) {
        // (come down on a péniche's deck or a pontoon, over the river: he
        // climbs back onto the quai)
        const u = this.rag.getUp(), s = g.safeGround.spot(u.x, u.z, 'péniche');
        this.rag.dispose(); this.rag = null;
        this.h.body.rotation.set(0, 0, 0); this.h.body.position.set(0, 0, 0);
        this.x = s.x; this.z = s.z; this.y = 0;
        leanPose(this.h.root, this.heading, null);
        return;
      }
      if (this.rag.asleep) {
        const u = this.rag.getUp();
        this.rag.dispose();
        this.rag = null;
        this.getup = new GetUp(this.h, u, this.y || 0);
        this.x = this.getup.x; this.z = this.getup.z; this.heading = this.getup.heading;
      }
      return;
    }
    if (!this.dead && this.getup) {
      const done = this.getup.update(dt);
      this.h.animState = 'getup'; this.h.animSpeed = 0; this.h.animClock = (this.h.animClock || 0) + dt;
      this.h.touch();
      if (done) {
        this.getup = null;
        this.h.body.rotation.set(0, 0, 0); this.h.body.position.set(0, 0, 0);
        leanPose(this.h.root, this.heading, null);
      }
      return;
    }
    this.traboule = Math.max(0, this.traboule - dt);
    this.hidden = this.traboule > 3;
    if (this.dead) {
      if (this.cuffed && this.vehicle) { g.arrest.updatePlayer(dt); return; } // (driven off while the screen fades)
      if (this.rag) {
        // Wasted: the body falls for real, the camera follows it.
        this.rag.update(dt);
        this.x = this.rag.x; this.z = this.rag.z;
        this.h.animState = 'ragdoll';
        this.h.touch();
        return;
      }
      this.h.animate(dt, 0, 'dead');
      return;
    }
    // On the tram (systems/tram.js): carried, F off at a station.
    if (this.tramRide && g.tram && g.tram.updateRider(this, dt)) return;
    // (or left unseen by whatever carried him: a van without windows)
    if (!this.vehicle && (this.h.root.parent !== g.scene || (!this.h.root.visible && !g.cam.hidPlayer))) {
      // Back on foot without going through the door (respawn, teleport).
      g.scene.add(this.h.root);
      this.h.root.rotation.set(0, this.heading, 0);
      this.h.root.visible = true;
    }
    if (!this.toldGun && this.weapon !== 'fists' && !this.vehicle && !WEAPONS[this.weapon].melee) {
      this.toldGun = true;
      firstTime(g, 'arme', [], 'Clic droit : viser. Clic gauche : tirer. R : recharger. Tab maintenu : changer d’arme.');
    }
    if (this.drivePrev && !this.vehicle) { const w0 = this.drivePrev; this.drivePrev = null; this.selectWeapon(w0); }
    if (input.wheel && !this.fish) this.cycleWeapon(input.wheel > 0 ? 1 : -1);
    for (let k = 1; k <= 9; k++) if (input.hit('Digit' + k)) { const id = this.carriedWeapons()[k - 1]; if (id) this.selectWeapon(id); }
    // In the air out of the helicopter (systems/parachute.js).
    if (this.sky && !this.vehicle && g.para.updatePlayer(this, dt)) return;
    // A rod over the parapet (systems/fishing.js).
    if (this.fish && !this.vehicle && g.fishing.updatePlayer(this, dt)) return;
    if (this.boarding && !this.vehicle && this.updateBoarding(dt)) return;
    if (this.alight && !this.vehicle && this.updateAlight(dt)) return;
    if (this.escape && !this.vehicle && updateEscape(this, dt)) return;
    if (this.vehicle && this.vehicle.plunge) g.plunge.ride(this, dt);
    else if (this.vehicle && this.vehicle.isBoat) this.updateBoating(dt);
    else if (this.vehicle) this.updateDriving(dt);
    else if (!g.interior && g.river && g.river.updatePlayer(this, dt)) g.audio.engine(false, 0, 0);
    else this.updateOnFoot(dt);
  }

  // At the helm of a boat: the river system does the physics.
  updateBoating(dt) {
    const g = this.game, input = g.input, v = this.vehicle;
    if (v.isHeli) { g.helis.drive(this, dt); return; }
    const controls = { throttle: input.throttle(), steer: input.steer() };
    const impact = g.river.driveBoat(v, dt, controls);
    if (impact > 4) {
      v.damage((impact - 4) * 22);
      g.audio.crash(impact * 0.7);
      g.cam.shake = Math.min(0.5, impact * 0.03);
      if (impact > 15) this.hurt((impact - 15) * 1.2);
    }
    this.x = v.x; this.z = v.z; this.y = v.y; this.heading = v.heading;
    this.speed = v.speed;
    if (input.take('KeyF') || (input.hit('Enter') && !g.missions.talking())) {
      if (v.speed > 9) g.hud.toast('Ralentissez avant de sauter à l’eau !');
      else this.exitVehicle();
    }
    if (input.hit('KeyN')) g.radio.next();
    if (input.hit('KeyH')) { g.audio.tone(v.def.big ? 120 : 330, 0.7, 0.12, 'sawtooth'); g.audio.tone(v.def.big ? 126 : 392, 0.7, 0.08, 'square'); }
    g.audio.engine(true, Math.min(1, Math.abs(v.forwardSpeed) / v.def.maxSpeed), Math.abs(controls.throttle));
    if (v.burnTimer > 0 && v.burnTimer < 3 && !v.dead) g.hud.help('Le bateau va exploser ! Sautez à l’eau (F) !');
    else if (v.speed < 9 && !g.hud.helpLocked) {
      const land = g.river.landingNear(v.x, v.z, v.halfW + 5.5);
      if (land) g.hud.help(land.ladder ? 'F : accoster et monter par l’échelle' : 'F : accoster au ponton');
    }
    if (this.vehicle) {
      v.seat(this.h, 0, dt);
      this.h.gun.visible = false;
    }
  }

  // About to hit something hard: the driver braces, arms locked on the
  // wheel, pressed back in the seat, chin down (h.braceK for the 'drive'
  // pose). A wall or a car within ~0.6 s at the speed he is going.
  braceCheck(v, dt) {
    const h = this.h, sp = v.forwardSpeed;
    let want = 0;
    if (!v.def.bike && !v.isBoat && sp > 9) {
      this.braceScan = (this.braceScan || 0) - dt;
      if (this.braceScan <= 0) {
        this.braceScan = 0.08;
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), reach = v.halfL + sp * 0.6;
        let hit = this.game.grid.rayDistance(v.x, v.z, fx, fz, reach, 0.5) < reach - 0.3;
        if (!hit) {
          const list = this.game.vehicles;
          for (let i = 0; i < list.length && !hit; i++) {
            const o = list[i];
            if (o === v || o.isBoat || Math.abs(o.x - v.x) > reach + 4 || Math.abs(o.z - v.z) > reach + 4) continue;
            const dx = o.x - v.x, dz = o.z - v.z, al = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
            // (closing on it: its speed along our way well under ours)
            const ov = (o.vx || 0) * fx + (o.vz || 0) * fz;
            if (al > 0 && al < reach + o.halfL && lat < v.halfW + o.halfW * 0.8 && (al - v.halfL - o.halfL) / Math.max(0.5, sp - ov) < 0.6) hit = true;
          }
        }
        this.braceHit = hit;
      }
      want = this.braceHit ? 1 : 0;
    } else this.braceHit = false;
    h.braceK = (h.braceK || 0) + (want - (h.braceK || 0)) * Math.min(1, dt * (want ? 14 : 3));
  }

  updateDriving(dt) {
    const g = this.game, input = g.input, v = this.vehicle;
    if (v.custody && g.custody.riding) { g.custody.ride(dt); return; } // (in the prisoner van, systems/custody.js)
    if (this.cuffed) { g.arrest.updatePlayer(dt); return; } // (in the back of the patrol car)
    if (v.driver !== 'player') { this.updatePassenger(dt); return; }
    if (this.hotwire && this.updateHotwire(v, dt)) return;
    if (!this.toldDrive && v.speed > 3) {
      this.toldDrive = true;
      if (!v.def.bike) firstTime(g, 'voiture', ['KeyS'], 'Au volant : {0} freine, Espace tire le frein à main, C regarde derrière, F descend.');
    }
    const controls = { throttle: input.throttle(), steer: input.steer(), handbrake: input.key('Space'), sprint: input.sprint() };
    // (W and Space together while stopped: a burnout, see carDynamics)
    controls.burnout = !v.def.bike && !v.isBoat && controls.handbrake && controls.throttle > 0.5 && v.speed < 6;
    // A long burnout or a smoky drift draws a crowd of phones.
    this.showT = v.smoking ? (this.showT || 0) + dt : Math.max(0, (this.showT || 0) - dt * 2);
    if (this.showT > 1.4 && !g.interior && !g.police.wanted) { g.peds.spectate(v.x, v.z, 32, 3, 7); }
    const pvx = v.vx, pvz = v.vz;
    this.braceCheck(v, dt);
    if (v.knocked) { g.audio.tone(62, 0.06, 0.05 + v.knocked * 0.35, 'triangle'); v.knocked = 0; }
    if (v.def.moto && this.wheelie(v, controls, dt)) return;
    const impact = v.physics(dt, controls, g.grid);
    // A scooter that hits something hard: the rider goes over the bars
    // (off a skateboard, much less does it).
    if (v.def.bike && impact > (v.def.skate ? 3 : 6.5) && !v.isBoat) { if (!v.def.skate) v.damage((impact - 6) * 14); this.throwOff(v, pvx, pvz, Math.max(impact, v.def.skate ? 7 : 0)); return; }
    // A kerb met by a wheel (systems/kerbBumps.js): the thump, and on two
    // wheels taken at a slant, a fall; little wheels square on, over the bars.
    const kerb = g.kerbs ? g.kerbs.drive(v, dt) : null;
    if (kerb === 'over') {
      this.throwOff(v, pvx, pvz, 6 + v.forwardSpeed * 0.5);
      v.vx = pvx * 0.1; v.vz = pvz * 0.1;
      g.hud.toast('Les petites roues butent sur la bordure : par-dessus le guidon.');
      return;
    }
    // The rear wheel locked while leaned over: the bike lowsides, slides
    // away on its flank and the rider skids down the road beside it.
    if (v.lowside) { this.lowside(v, kerb === 'fall'); return; }
    // A skateboard rolled straight into a kerb: the wheels stop dead, the
    // rider does not (an ollie, Space, hops it).
    if (v.def.skate) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), ft = g.grid.type(v.x + fx * 0.45, v.z + fz * 0.45);
      if (this.skBoard !== v || v.speed < 0.3) { this.skBoard = v; this.skPrev = -1; }
      if (this.skPrev === T.ROAD && ft === T.OPEN && !(v.ollieT > 0) && v.forwardSpeed > 2.2) {
        this.skPrev = ft;
        if (!this.kerbTold) { this.kerbTold = true; g.hud.toast('Le trottoir pris de face, ça ne pardonne pas : sautez-le (Espace) !'); }
        g.stats.skateBails = (g.stats.skateBails || 0) + 1;
        this.throwOff(v, pvx, pvz, 6 + v.forwardSpeed * 0.5);
        v.vx = pvx * 0.1; v.vz = pvz * 0.1;
        return;
      }
      this.skPrev = v.ollieT > 0 ? -1 : ft;
    }
    // (the car takes the blow whether or not its driver stays in)
    if (impact > 4) {
      v.damage((impact - 4) * 30);
      g.audio.crash(impact);
      g.cam.shake = Math.min(0.6, impact * 0.03);
    }
    // A head-on crash at speed, no seat belt: out through the windscreen.
    // (more likely the harder it was: one in four at 65 km/h into a wall,
    // most times past 85)
    if (!v.def.bike && !v.isBoat && impact > 16 && Math.random() < clamp((impact - 15) / 11, 0, 0.85)) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      // (the change of velocity: the engine's own for a simulated car)
      const dv = v.dyn && v.joltDv ? v.joltDv : { x: v.vx - pvx, z: v.vz - pvz };
      if (-(dv.x * fx + dv.z * fz) > impact * 0.6) { this.throughWindscreen(v, v.vx - dv.x, v.vz - dv.z, impact); return; }
    }
    if (impact > 14) this.hurt((impact - 14) * 1.5);
    this.x = v.x; this.z = v.z; this.heading = v.heading;
    this.speed = v.speed;
    if (input.take('KeyF') || (input.hit('Enter') && !g.missions.talking())) this.exitVehicle();
    if (!this.vehicle) { this.driveAim = null; return; }
    // Drive-by: a one-handed gun out of the window while still steering
    // (a fire engine's roof monitor instead, systems/fireHose.js).
    const w = WEAPONS[this.driveGun(v)];
    const hose = v.monitor && g.hose ? g.hose.drive(v, dt) : false;
    const canShoot = !hose && !v.monitor && !v.isBoat && !v.dead && w && (w.id === 'pistol' || w.id === 'smg');
    if (canShoot && input.aiming()) {
      this.driveAim = wrapAngle(g.cam.yaw + Math.PI - v.heading);
      this.h.setGun(gunKind(this, w));
      g.weapons.playerFire(dt);
    } else {
      this.driveAim = null;
      if (canShoot && input.firing() && (input.clicked & 1)) g.hud.help('Clic droit pour viser par la fenêtre');
    }
    if (input.hit('KeyN')) g.radio.next();
    if (input.hit('KeyH') && (v.def.police || v.def.ambulance || v.def.fire) && !v.def.bike) {
      // A police car or an ambulance: the siren and the lights instead.
      v.siren = !v.siren;
      g.hud.toast(v.siren ? 'Sirène et gyrophares : la circulation s’écarte' : 'Sirène coupée');
    } else if (input.hit('KeyH')) {
      if (v.def.cycle) g.audio.bell(); else g.audio.horn();
      g.peds.honk(v); if (!v.def.cycle) { g.traffic.honked(v); if (!(g.carMeet && g.carMeet.horn()) && g.streetRace) g.streetRace.horn(); } if (g.pigeons) g.pigeons.scare(v.x, v.z, v.def.cycle ? 10 : 22);
    }
    // The real engine speed when the car is simulated: the note drops at
    // each gear change and races when the wheels spin.
    const rpm01 = v.dyn ? clamp((Math.max(800, v.dyn.rpm || 0) - 800) / 5700, 0, 1) : Math.min(1, Math.abs(v.forwardSpeed) / v.def.maxSpeed);
    if (v.def.cycle) g.audio.engine(false, 0, 0);
    else if (v.stalled) {
      // The engine died in the crash: silence, steam, and the starter while
      // he holds a pedal down, until it catches.
      g.audio.engine(false, 0, 0);
      if (!v.stallTold) { v.stallTold = true; g.hud.toast('Le moteur a calé dans le choc : tenez Z ou S pour lancer le démarreur'); }
      if (Math.abs(controls.throttle) > 0.1) {
        const r = v.starter(dt);
        if ((this.crankSnd = (this.crankSnd || 0) - dt) <= 0) { this.crankSnd = 0.14; g.audio.tone(46 + Math.random() * 8, 0.11, 0.07, 'sawtooth'); g.audio.noiseBurst(0.08, 380, 0.05); }
        if (r === 'caught') { g.audio.noiseBurst(0.35, 160, 0.22); g.audio.tone(60, 0.4, 0.1, 'sawtooth', 0, 30); g.hud.toast('Le moteur repart'); }
      }
    } else g.audio.engine(true, rpm01, Math.abs(controls.throttle), v.def.bike ? 'bike' : v.def.bus ? 'bus' : 'car');
    // Squealing tyres: sliding sideways, spinning or locked on the road.
    let slip = 0;
    if (v.dyn && v.dyn.wheels) {
      for (const o of v.dyn.wheels) {
        if (!o.contact) continue;
        slip = Math.max(slip, (o.lat - 0.1) * 4, (Math.abs(o.lon) - 0.45) * 1.5);
      }
    } else if (!v.isBoat) {
      const vS = Math.abs(v.vx * Math.cos(v.heading) - v.vz * Math.sin(v.heading));
      slip = (vS - 2) * 0.3 + (v.handbrakeOn ? 0.4 : 0);
    }
    // (a burnout squeals standing still: the tread speed counts, not the car's)
    let tread = v.speed;
    if (v.dyn && v.dyn.wheels) for (const o of v.dyn.wheels) if (o.contact) tread = Math.max(tread, Math.abs((o.av || 0) * v.wheelR));
    g.audio.tyres(clamp(slip, 0, 1) * clamp((tread - 2) / 6, 0, 1) * g.surfaces.squeal, Math.min(1, tread / 30));
    // Burning car: get out!
    if (v.burnTimer > 0 && v.burnTimer < 2.5 && !v.dead) g.hud.help('Le véhicule va exploser ! Sortez (F) !');
    // On its side or its roof: rock it back onto its wheels.
    else if (v.dyn && v.upY < 0.55 && v.speed < 2.5 && !v.dead) {
      if (!g.hud.helpLocked) g.hud.help('Q / D : balancer la voiture pour la remettre sur ses roues');
      this.rockT = (this.rockT || 0) - dt;
      if (controls.steer && this.rockT <= 0) { this.rockT = 0.6; g.bodies.dyn.rock(v, controls.steer); }
    }
    if (this.vehicle) {
      this.h.driveAim = this.driveAim;
      v.seat(this.h, 0, dt);
      this.h.gun.visible = this.driveAim !== null;
    }
  }

  // In the passenger seat, Jo at the wheel (systems/partner.js): he
  // rides, fires out of the window, changes the station. F asks her to
  // pull up (F again at speed: out he jumps). Nobody at the wheel any
  // more: he slides across to it.
  updatePassenger(dt) {
    const g = this.game, input = g.input, v = this.vehicle, d = v.driver;
    if (!d || d.dead || d.removed || d.inVehicle !== v) { v.driver = 'player'; this.seatIdx = 0; return; }
    this.x = v.x; this.z = v.z; this.heading = v.heading; this.speed = v.speed;
    if (input.take('KeyF') || (input.hit('Enter') && !g.missions.talking())) {
      if (v.speed > 3.5 && !(this.askStopT > g.time - 3) && g.partner && g.partner.pullOver(v)) this.askStopT = g.time;
      else {
        this.exitVehicle();
        if (!this.vehicle) { this.driveAim = null; this.seatIdx = 0; return; }
      }
    }
    const w = WEAPONS[this.driveGun(v)];
    // (beside Jo at the wheel of a fire engine: the roof monitor is his)
    const hose = v.monitor && g.hose ? g.hose.drive(v, dt) : false;
    const canShoot = !hose && !v.monitor && !v.dead && w && (w.id === 'pistol' || w.id === 'smg');
    if (canShoot && input.aiming()) {
      this.driveAim = wrapAngle(g.cam.yaw + Math.PI - v.heading);
      this.h.setGun(gunKind(this, w));
      g.weapons.playerFire(dt);
    } else {
      this.driveAim = null;
      if (canShoot && input.firing() && (input.clicked & 1)) g.hud.help('Clic droit pour viser par la fenêtre');
    }
    if (input.hit('KeyN')) g.radio.next();
    const rpm01 = v.dyn ? clamp((Math.max(800, v.dyn.rpm || 0) - 800) / 5700, 0, 1) : Math.min(1, Math.abs(v.forwardSpeed) / v.def.maxSpeed);
    g.audio.engine(true, rpm01, Math.abs(v.throttle || 0), 'car');
    // (her tyres squeal too)
    let slip = 0;
    if (v.dyn && v.dyn.wheels) for (const o of v.dyn.wheels) if (o.contact) slip = Math.max(slip, (o.lat - 0.1) * 4, (Math.abs(o.lon) - 0.45) * 1.5);
    g.audio.tyres(clamp(slip, 0, 1) * clamp((v.speed - 2) / 6, 0, 1) * g.surfaces.squeal, Math.min(1, v.speed / 30));
    if (v.burnTimer > 0 && v.burnTimer < 2.5 && !v.dead) g.hud.help('Le véhicule va exploser ! Sortez (F) !');
    this.seatIdx = 1;
    this.h.driveAim = this.driveAim;
    v.seat(this.h, 1, dt);
    this.h.gun.visible = this.driveAim !== null;
  }

  // Through the windscreen: over the bonnet and onto the road, with the
  // speed the car had.
  throughWindscreen(v, vx, vz, k) {
    const g = this.game, fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    if (v.punchScreen) v.punchScreen(); else if (v.crackGlass) v.crackGlass();
    this.exitVehicle(true);
    this.x = v.x + fx * v.halfL * 0.45; this.z = v.z + fz * v.halfL * 0.45;
    this.heading = v.heading;
    this.y = (v.y || 0) + v.def.hgt * 0.75;
    this.h.root.position.set(this.x, this.y, this.z);
    g.audio.glass();
    g.effects.sparks(new THREE.Vector3(this.x, this.y + 0.3, this.z), 0xd8ecff, 14);
    if (this.knockDown({ x: vx * 0.8, y: 2.2 + k * 0.05, z: vz * 0.8 }, 4 + k * 0.1)) this.hurt(Math.min(60, (k - 12) * 2.2));
    this.y = 0;
    g.cam.shake = 0.6;
  }

  // Thrown off a two-wheeler: out of the seat and through the air, still
  // carrying the speed it had; the machine slides on without him.
  // On a motorbike, Shift with the throttle open lifts the front wheel: it
  // rises to a balance point and wavers there, more the longer it is held;
  // let it climb too far and the bike loops over. With the front up the
  // bars hardly steer. Lands with a thump; a long one is counted.
  wheelie(v, controls, dt) {
    const g = this.game, fv = v.forwardSpeed || 0;
    const want = controls.sprint && controls.throttle > 0.5 && fv > 1.5 && fv < 40;
    v.wA = v.wA || 0; v.wV = v.wV || 0;
    if (want) {
      this.wheelieT = (this.wheelieT || 0) + dt;
      const amp = Math.min(0.42, 0.12 + 0.07 * this.wheelieT);
      const target = 0.5 + amp * Math.sin(this.wheelieT * 1.7 + (v.id % 5));
      v.wV += ((target - v.wA) * 16 - v.wV * 3.6) * dt;
    } else {
      this.wheelieT = 0;
      // (falling back: gravity about the rear tyre, faster as it drops)
      v.wV -= (3 + 9 * Math.cos(v.wA)) * dt * (v.wA > 0 ? 1 : 0);
    }
    const was = v.wA;
    v.wA = Math.max(0, v.wA + v.wV * dt);
    if (v.wA === 0) {
      if (was > 0 && v.wV < -1.1) { v.bump = Math.min(2, -v.wV * 0.4); g.audio.noiseBurst(0.12, 160, Math.min(0.4, -v.wV * 0.08)); if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.05); }
      v.wV = Math.max(0, v.wV);
    }
    if (v.wA > (this.wheelieD ? 0.03 : 0.12)) {
      controls.steer *= 0.3;
      this.wheelieD = (this.wheelieD || 0) + Math.abs(fv) * dt;
      // (a long one gets the phones out, like a burnout)
      if (this.wheelieD > 25 && !g.interior && !g.police.wanted) g.peds.spectate(v.x, v.z, 30, 3, 6);
    } else if (this.wheelieD) {
      if (this.wheelieD > 15) {
        const m = Math.round(this.wheelieD);
        g.stats.bestWheelie = Math.max(g.stats.bestWheelie || 0, m);
        g.hud.toast(`Wheelie : ${m} m` + (m >= g.stats.bestWheelie ? ' (record)' : ''));
      }
      this.wheelieD = 0;
    }
    // Over the top: the bike goes over backwards and so does the rider.
    if (v.wA > 1.05) {
      const hx = Math.sin(v.heading), hz = Math.cos(v.heading);
      v.wA = 0; v.wV = 0; this.wheelieD = 0;
      v.vx *= 0.4; v.vz *= 0.4; v.speed *= 0.4;
      g.audio.crash(9);
      this.throwOff(v, v.vx * 0.5 - hx * 2.5, v.vz * 0.5 - hz * 2.5, 9);
      return true;
    }
    return false;
  }

  lowside(v, kerb = false) {
    const side = v.lowside, vx = v.vx, vz = v.vz, sp = Math.hypot(vx, vz);
    v.lowside = 0;
    // (the rider low and sliding, not launched)
    this.throwOff(v, vx * 0.95, vz * 0.95, Math.min(8, 4 + sp * 0.15), 0.25);
    // The bike keeps most of its speed and falls towards its lean.
    v.vx = vx * 0.85; v.vz = vz * 0.85;
    v.knock = -side;
    v.bikeLean = 0;
    this.game.hud.toast(kerb ? 'La roue avant prend la bordure en biais : chute.' : 'Roue arrière bloquée en virage : la moto se couche.');
  }

  throwOff(v, vx, vz, k, upK = 1) {
    const g = this.game;
    const hx = Math.sin(v.heading), hz = Math.cos(v.heading);
    this.exitVehicle(true);
    const x = v.x + hx * 0.5, z = v.z + hz * 0.5;
    if (!g.grid.blocked(x, z)) { this.x = x; this.z = z; }
    else if (!g.grid.blocked(v.x, v.z)) { this.x = v.x; this.z = v.z; }
    this.heading = v.heading;
    this.h.root.position.set(this.x, (this.y || 0) + 0.35, this.z);
    this.h.root.updateMatrixWorld(true);
    const up = (1.6 + Math.min(3.5, k * 0.2)) * upK;
    this.knockDown({ x: vx * 0.8, y: up, z: vz * 0.8 }, 3 + Math.min(6, k * 0.3));
    this.hurt(Math.min(45, (k - 5) * 3.5));
    g.audio.crash(k);
    g.cam.shake = Math.min(0.6, k * 0.04);
    v.vx *= 0.35; v.vz *= 0.35;
    v.throttle = 0;
    v.knock = Math.random() < 0.5 ? -1 : 1;
  }

  // Change clothes (fitting room, staff uniform): rebuild the body.
  setOutfit(outfit, force = false) {
    // (Jo played: her own clothes stay on; systems/partner.js swaps with force)
    if (!force && this.game.partner && this.game.partner.as) { this.game.hud.toast('Jo garde ses propres fringues.'); return false; }
    this.stains.clear(); // (clean clothes)
    const old = this.h;
    this.h = new Humanoid(outfit);
    this.h.hero = true; // always in full detail
    this.outfit = outfit;
    this.h.root.position.copy(old.root.position);
    this.h.root.rotation.copy(old.root.rotation);
    this.game.scene.remove(old.root);
    old.dispose();
    this.game.scene.add(this.h.root);
    // (his hat and glasses on the new body, entities/clothes.js)
    if (this.game.wardrobe) this.game.wardrobe.dress();
  }

  updateOnFoot(dt) {
    const g = this.game, input = g.input;
    g.audio.engine(false, 0, 0);
    if (this.busy) {
      // Busy with an action (cooking, toilets, fitting room…): stand still.
      this.vx = this.vz = 0; this.speed = 0;
      if (this.busyHeading !== undefined) this.heading = dampAngle(this.heading, this.busyHeading, 10, dt);
      // (a blow struck with what is in his hand: the gun stays out)
      const bw = this.busyGun && WEAPONS[this.weapon];
      this.h.gun.visible = !!bw && this.weapon !== 'fists' && (!bw.melee || !!bw.gun);
      if (this.h.gun.visible) this.h.setGun(gunKind(this, bw));
      this.h.animate(dt, this.busySpeed || 0, this.busyAnim || 'work', this.busyK || 0);
      this.h.root.position.set(this.x, this.busyY || 0, this.z);
      leanPose(this.h.root, this.heading, null);
      return;
    }
    if (this.vault) { this.updateVault(dt); return; }
    if (this.climbCar) { this.updateClimbCar(dt); return; }
    if (this.onCar) { this.rideCar(dt); if (this.rag) return; }
    if (this.roll) { this.updateRoll(dt); return; }
    if (this.choke) { this.updateChoke(dt); return; }
    if (this.cuffed) { this.updateCuffed(dt); return; }
    if (this.cuffs) { this.updateCuffRun(dt); return; }
    if (this.stow) { this.updateStow(dt); return; }
    if (this.drag) { this.updateDrag(dt); return; }
    if (this.sit) { this.updateSit(dt); return; }
    if (this.wrest) { this.updateWrest(dt); return; }
    if (g.pickpocket.active && g.pickpocket.updatePlayer(dt)) return;
    if (g.deals.active && g.deals.updatePlayer(dt)) {
      this.h.root.position.set(this.x, this.y || 0, this.z);
      leanPose(this.h.root, this.heading, null);
      return;
    }
    if (g.charges.plant && g.charges.updatePlayer(dt)) {
      this.h.root.position.set(this.x, this.y || 0, this.z);
      leanPose(this.h.root, this.heading, null);
      return;
    }
    if (g.atmRaid.active && g.atmRaid.updatePlayer(dt)) {
      this.h.root.position.set(this.x, this.y || 0, this.z);
      leanPose(this.h.root, this.heading, null);
      return;
    }
    if (g.bounty.active && g.bounty.updatePlayer(dt)) {
      this.h.root.position.set(this.x, this.y || 0, this.z);
      leanPose(this.h.root, this.heading, null);
      return;
    }
    if (g.armory.active && g.armory.updatePlayer(dt)) {
      this.h.root.position.set(this.x, this.y || 0, this.z);
      leanPose(this.h.root, this.heading, null);
      return;
    }
    if (g.loot.active && g.loot.updatePlayer(dt)) {
      this.h.root.position.set(this.x, this.y || 0, this.z);
      leanPose(this.h.root, this.heading, null);
      return;
    }
    // Giving yourself up (X held while wanted): hands up, the police come and
    // cuff you instead of shooting. Moving off or X again calls it off.
    const wanted = g.police.wanted > 0 && !g.interior;
    if (this.surrender) {
      this.surrenderT += dt;
      const a = input.axis();
      if (!wanted || input.hit('KeyX') || (this.surrenderT > 0.6 && Math.hypot(a.x, a.y) > 0.5)) { this.surrender = false; this.xBlock = true; }
      else {
        this.vx = this.vz = 0; this.speed = 0;
        this.h.gun.visible = false;
        if (!g.hud.helpLocked) g.hud.help('Vous vous rendez : la police vient vous arrêter (X ou déplacement pour reprendre)');
        this.h.animate(dt, 0, 'hands');
        this.h.root.position.set(this.x, this.y || 0, this.z);
        leanPose(this.h.root, this.heading, null);
        return;
      }
    }
    // X: down on the belly (a tap), or hands up when wanted (held).
    const xs = this.surrender ? null : this.xKey(dt, wanted);
    if (xs === 'hold' && wanted && !this.dead) {
      if (this.prone) this.clearProne();
      this.surrender = true; this.surrenderT = 0;
      if (g.cover.active) g.cover.leave();
      return;
    }
    if (this.prone) { this.updateProne(dt, xs === 'tap'); return; }
    if (xs === 'tap' && this.startProne()) return;
    const ax = input.axis();
    const aiming = input.aiming() && !WEAPONS[this.weapon].melee && !WEAPONS[this.weapon].pour;
    // Right button with fists or a club: the guard, turned to whoever is
    // squaring up close by.
    this.guard = input.aiming() && WEAPONS[this.weapon].melee && !this.busy;
    if (this.guard) {
      let foe = null, fd = 3.5;
      for (const p of g.peds.list) { if (p.dead || p.inVehicle || !(p.brain || p.state === 'chase')) continue; const d = dist(p.x, p.z, this.x, this.z); if (d < fd) { fd = d; foe = p; } }
      if (foe) this.heading = dampAngle(this.heading, Math.atan2(foe.x - this.x, foe.z - this.z), 10, dt);
    }
    const photo = g.phone && g.phone.camera ? g.phone : null; // phone camera in hand
    const camYaw = g.cam.yaw;
    // In cover the cover system moves the player (slide, stand up, lean out).
    const inCover = !photo && g.cover.update(dt, aiming);
    if (inCover) { this.vy = 0; this.y = 0; }
    else {
    // Camera-relative movement. Camera looks along (-sin yaw, -cos yaw).
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = -fz, rz = fx; // screen right
    let mx = fx * ax.y + rx * ax.x, mz = fz * ax.y + rz * ax.x;
    const ml = Math.hypot(mx, mz);
    let target = 0;
    const sprint = input.sprint() && this.stamina > 0.05 && !aiming && !photo;
    // (C: stealthy walk, harder for the police to notice)
    this.sneak = input.key('AltLeft') || input.key('KeyC');
    if (ml > 0.1) {
      mx /= ml; mz /= ml;
      target = aiming || photo ? 2.2 : sprint ? 7.0 : 4.0;
      if (this.sneak) target = 1.6;
    }
    // Fitness (gym sessions, 0-100) makes sprints last longer and a little faster.
    const fit = (g.stats.fitness || 0) / 100;
    if (sprint && ml > 0.1) target += fit * 0.8;
    // Running shoes bought at Courir: a little faster everywhere.
    if (g.stats.sneakers && ml > 0.1 && !aiming && !photo) target += sprint ? 0.6 : 0.25;
    // Up a slope (relief.js) he slows and a sprint winds him sooner; down a
    // gentle one he lets himself go a little, down a steep one he holds back.
    let grade = 0;
    if (ml > 0.1 && !g.interior && reliefPull(this.x, this.z, _pull)) {
      grade = -(_pull[0] * mx + _pull[1] * mz) / 9.81;
      target *= grade > 0 ? Math.max(0.55, 1 - grade * (sprint ? 1.9 : 1.4)) : grade > -0.1 ? 1 - grade * 0.5 : Math.max(0.8, 1.05 + (grade + 0.1) * 1.5);
    }
    this.grade = grade;
    // Through deep snow he wades (snow.js): slower, and it winds him.
    const deep = g.snow && g.snow.on && !g.interior && this.ice && this.ice.d.snow > 2 ? this.ice.d.snow : 0;
    if (deep && ml > 0.1) { target *= g.snow.wade(deep); grade += deep / 200; }
    this.stamina = clamp(this.stamina + (sprint && ml > 0.1 ? -dt * 0.12 * (1 - fit * 0.5) * (1 + Math.max(0, grade) * 6) : dt * 0.2), 0, 1);
    // Badly hurt, or shot in the leg: a limp, and no sprinting.
    this.legT = Math.max(0, (this.legT || 0) - dt);
    const limp = Math.max(clamp((32 - this.health) / 20, 0, 1), this.legT > 0 ? 0.75 : 0);
    this.h.limp = limp;
    if (limp > 0 && ml > 0.1) target = Math.min(target, (aiming || photo ? 2.2 : 4.0) - 1.6 * limp);
    if (this.shield) target = Math.min(target, 1.5);
    // (a bank's holdall full of notes on his back: no full sprint)
    if (sprint && ml > 0.1 && g.bankJob && g.bankJob.bag) target -= g.bankJob.weight();
    // (a television in his arms: a careful walk, no running)
    if (g.burglary && g.burglary.carry && ml > 0.1) target = Math.min(target, this.sneak ? 1.4 : 2.6);
    // (a chair, a bin, a bike in his arms: the heavier, the slower)
    if (g.carry && g.carry.held && ml > 0.1) target = Math.min(target, g.carry.maxSpeed());
    // In the wind (windPush.js): leaned into it, slower against it, moved
    // by a gust past what his legs hold.
    if (g.windPush) target *= g.windPush.hero(this, dt, mx, mz, ml > 0.1);
    const strafe = aiming || photo || this.shotT > 0 || !!this.shield;
    const face = photo ? camYaw + (photo.selfie ? 0 : Math.PI) : camYaw + Math.PI;
    const pvx = this.vx || 0, pvz = this.vz || 0;
    stepMotion(this, dt, ml > 0.1 ? Math.atan2(mx, mz) : null, target, strafe ? face : null, this.y > 0.01);
    // On ice the feet push no harder than it holds: he slides on, turns and
    // stops late, and a step may slip (frost.js).
    if (g.frost.on && this.y <= 0.01 && !g.interior && !this.onCar && this.onIce(dt, pvx, pvz)) return;
    // stepMotion only sets the velocity: the body still has to travel.
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    if (this.windDrift) g.windPush.heroDrift(this, dt);
    // Jump.
    if (input.hit('Space') && this.y <= 0.001 && !this.shield && !(this.speed < 0.5 && g.missions.talking())) { // (standing still in a dialogue: next line)
      // Aiming and moving: a combat roll that way instead of a jump.
      if (aiming && ml > 0.1 && !g.cover.active) {
        this.roll = { t: 0, dur: 0.7, dx: mx, dz: mz };
        g.audio.tone && g.audio.tone(140, 0.12, 0.05, 'triangle', 0.35);
        return;
      }
      const dv = !g.interior && g.river ? g.river.canDive(this) : null;
      if (dv && !dv.blocked) { g.river.startDive(this, dv); return; }
      if (this.tryVault()) return;
      if (this.tryClimbCar()) return;
      this.vy = 5.2;
    }
    // A stunt ramp (stunts.js): up its deck from the toe; its sides are walls.
    let rampY = g.stunts ? g.stunts.floorAt(this.x, this.z, this.y) : 0;
    if (rampY < 0) { this.x -= this.vx * dt; this.z -= this.vz * dt; rampY = Math.max(0, g.stunts.floorAt(this.x, this.z, this.y)); }
    // The floor: the ground, or the top of a car he is up on.
    const top = this.y > 0.3 || this.onCar ? this.carTopAt(this.x, this.z) : null;
    const carFloor = top && this.y >= top.y - 0.35 ? top.y : 0;
    const floor = Math.max(rampY, carFloor);
    if (top && carFloor && top.v !== this.onCar && this.y <= carFloor + 0.05 && !this.rag) this.mountCar(top.v);
    if (this.onCar && (!top || top.v !== this.onCar || !carFloor)) this.onCar = null; // (stepped off the edge)
    this.vy -= 15 * dt;
    this.y = Math.max(floor, this.y + this.vy * dt);
    if (this.y <= floor) {
      // Touchdown: the legs absorb it.
      if (this.vy < -2) this.h.land = { t: 0, k: clamp(-this.vy / 7, 0.35, 1) };
      if (this.vy < -3 && floor > 0) this.game.audio.tone(95, 0.12, 0.06, 'triangle'); // (a boom on the roof)
      if (this.onCar && floor) this.y = floor; // (the car's own bounce)
      this.vy = 0;
    }
    }
    const preX = this.x, preZ = this.z;
    this.collide();
    if (!inCover && this.speed > 0.01 && dt > 0) {
      // Pushed back by a wall or a car: the momentum goes into it, no
      // running on the spot against a facade.
      const ux = this.vx / this.speed, uz = this.vz / this.speed;
      const back = -((this.x - preX) * ux + (this.z - preZ) * uz) / dt;
      if (back > 0.05) {
        this.speed = Math.max(0, this.speed - back);
        this.vx = ux * this.speed; this.vz = uz * this.speed;
      }
    }
    if (inCover) this.lean = null;
    if (this.shield) this.holdShield(dt);
    this.shotT = Math.max(0, this.shotT - dt);
    this.punchT = Math.max(0, this.punchT - dt);
    if (this.punchT <= 0) this.stomp = false;
    g.weapons.tickPending(dt);
    // Weapons (or throw what you are carrying).
    if (g.props.held) {
      this.h.gun.visible = false;
      if (input.clicked & 1) g.props.throw();
    } else if (!(g.carry && g.carry.fire())) g.weapons.playerFire(dt);
    // Threatening people.
    if (aiming) {
      const cam = g.camera;
      const d = new THREE.Vector3();
      cam.getWorldDirection(d);
      const o = cam.position.clone();
      o.y -= g.cam.reliefY || 0; // (back to the level world: relief.js)
      const hit = g.weapons.trace(o.addScaledVector(d, 2.5), d, 25, this);
      if (hit && hit.kind === 'ped') {
        g.peds.aimedAt(hit.target, dt);
        g.events.emit('aimPed', hit.target);
      } else if (hit && hit.kind === 'vehicle' && this.weapon !== 'fists' && !g.interior) {
        const dv = dist(hit.target.x, hit.target.z, this.x, this.z);
        if (dv < 14) g.traffic.holdUp(hit.target, dv);
      }
      this.aimTarget = hit;
    } else this.aimTarget = null;
    // Interactions.
    const v = g.interior ? null : this.nearestVehicle();
    const tr = g.interior ? null : this.nearTraboule();
    const cab = v && g.taxi.waiting(v) && dist(v.x, v.z, this.x, this.z) < 5 ? v : null;
    // A Vélo'v in its dock, within reach.
    const dock = !v && !g.interior && !this.dead && g.debris ? g.debris.nearest(this.x, this.z, 1.7, 'velov') : null;
    // A body on the ground within reach: E drags it away by the arms.
    if ((this.bodyScan = (this.bodyScan || 0) - dt) <= 0) {
      this.bodyScan = 0.25;
      this.bodyTo = !g.interior && !this.dead && !aiming && !photo && !this.shield ? this.bodyNear() : null;
      this.friskTo = !this.bodyTo && !g.interior && !this.dead && !aiming && !photo && !this.shield ? g.loot.frisky(this) : null;
      this.benchTo = !this.bodyTo && !g.interior && !this.dead && !aiming && !photo && !this.shield && this.speed < 2.5 ? this.benchNear() : null;
      // (someone's back within reach: a pocket to go through)
      // (a traveller's wheeled case within reach: E snatches it)
      this.caseTo = !this.bodyTo && !this.benchTo && !aiming && !photo && !this.shield && !this.caseHeld && g.suitcases.list.length ? g.suitcases.candidate() : null;
      this.pocketTo = !this.bodyTo && !this.benchTo && !this.caseTo && !aiming && !photo && !this.shield ? g.pickpocket.candidate() : null;
      // (an armed man right in front, bare hands or a blade: G wrests the gun)
      this.gunTo = !g.interior && !this.dead && !photo && !this.shield && WEAPONS[this.weapon].melee ? g.peds.grabGunTarget(this) : null;
      // (the back of a car with someone in the boot: E pulls one out)
      const bc = g.bootBodies.cars.size && !g.interior && !this.dead && !aiming && !photo && !this.shield && !this.bodyTo ? this.bootCar() : null;
      this.bootTo = bc && g.bootBodies.count(bc) ? bc : null;
      // (the boot of a car he drove: his guns, E: systems/armory.js)
      this.armBootTo = !this.bootTo && !this.bodyTo && !g.interior && !this.dead && !aiming && !photo && !this.shield && !this.drag ? g.armory.bootNear(this) : null;
    }
    const armBoot = this.armBootTo && !this.armBootTo.removed && this.armBootTo.speed < 0.3 ? this.armBootTo : null;
    // (a gun on the ground and no room for it: E swaps it for his)
    const swap = g.pickups.swapTo && g.pickups.swapTo.active && !aiming ? g.pickups.swapTo : null;
    const bootTo = this.bootTo && !this.bootTo.removed && g.bootBodies.count(this.bootTo) ? this.bootTo : null;
    const gunTo = this.gunTo && !this.gunTo.dead && this.gunTo.h.gun.visible && dist(this.gunTo.x, this.gunTo.z, this.x, this.z) < 1.6 ? this.gunTo : null;
    const bench = this.benchTo && !this.benchTo.b.closed && !this.benchTo.b.seats?.[this.benchTo.slot] ? this.benchTo : null;
    const body = this.bodyTo && !this.bodyTo.removed && this.bodyTo.dead ? this.bodyTo : null;
    // (a buyer waiting for his pralines, or two guns on him: systems/deals.js)
    const deal = g.deals.job && !g.interior && !this.dead && !photo && !this.shield ? g.deals.prompt(this) : null;
    // (a man to tie up, walk off, hand over or photograph: systems/bounty.js)
    const bty = g.bounty.job && !g.interior && !this.dead && !photo && !this.shield && !aiming ? g.bounty.prompt(this) : null;
    // (a bank's cash machine, a cassette, the igniter: systems/atmRaid.js)
    // (a block of plastic in hand by a car or a machine: systems/charges.js has E)
    const atm = !g.interior && !this.dead && !photo && !this.shield && !aiming && !this.drag && !(g.charges && g.charges.prompt) ? g.atmRaid.prompt(this) : null;
    const frisk = this.friskTo && !this.friskTo.removed && !this.friskTo.dead && !this.friskTo.searched && this.friskTo.downed && this.friskTo.downed.give ? this.friskTo : null;
    // E pressed on a body: let go soon = search it, still held = drag it.
    if (this.eHold) {
      const H = this.eHold, hp = H.p;
      H.t += dt;
      if (hp.removed || !hp.dead || hp.dragBy || aiming || dist(hp.x, hp.z, this.x, this.z) > 2.6) this.eHold = null;
      else if (input.key('KeyE') || input.key('pad:KeyE')) { if (H.t > 0.3) { this.eHold = null; this.startDrag(hp); return; } }
      else { this.eHold = null; if (g.loot.start(hp)) return; }
    }
    const caseTo = this.caseTo && !this.caseTo.removed && !this.caseTo.dead && this.caseTo.suitcase && !this.caseHeld ? this.caseTo : null;
    const pocket = this.pocketTo && !this.pocketTo.removed && !this.pocketTo.dead && !this.pocketTo.picked && dist(this.pocketTo.x, this.pocketTo.z, this.x, this.z) < 1.4 ? this.pocketTo : null;
    // What a key would do here and now, the most wanted first: the same list
    // is shown on screen (hud.offer) and answers the key, so what is
    // written is what happens. (weak: gives way to anything else on the key.)
    const offers = this.offers; offers.length = 0;
    const offer = (key, text, act, opts = null) => { offers.push({ key, text, act, weak: !!(opts && opts.weak), stop: !(opts && opts.go) }); };
    const go = GO, weak = WEAK;
    // Aiming close at someone: F grabs them as a human shield (F lets go).
    const grab = !this.shield && aiming && !g.interior ? this.shieldCandidate() : null;
    if (this.shield) offer('F', 'relâcher l’otage', () => this.releaseShield(), go);
    else if (grab) offer('F', 'prendre en otage', () => this.takeShield(grab), go);
    else if (cab) offer('F', g.hud.waypoint ? 'monter dans le taxi (course jusqu’au point GPS)' : 'monter dans le taxi (posez d’abord un point sur la carte, M)', () => g.taxi.ride(), go);
    else if (v && !this.onCar && this.y < 0.3) offer('F', boardText(v), () => { if (g.burglary.carry) g.burglary.blocked(); else this.boardVehicle(v); }, go);
    else if (dock) offer('F', 'décrocher un Vélo’v', () => this.takeVelov(dock), go);
    if (!g.interior) {
      if (g.burglary.wantsE()) offer('E', '', () => g.burglary.use());
      if (tr) offer('E', 'prendre la traboule', () => this.useTraboule(tr.t, tr.fromA), go);
    }
    if (bty) offer('E', bty, () => g.bounty.use());
    if (deal) offer('E', deal, () => g.deals.use());
    if (atm && !body) offer('E', atm.text, () => g.atmRaid.use());
    if (swap) offer('E', g.armory.swapHelp(swap), () => g.armory.swapGround(swap));
    if (body) {
      // (a tap goes through the pockets, E held drags it away; searched: drag)
      if (g.loot.searched(body)) offer('E', 'traîner le corps (déjà fouillé)', () => this.startDrag(body), weak);
      else offer('E', 'fouiller le corps (maintenir : le traîner)', () => { this.eHold = { p: body, t: 0 }; }, go);
    }
    if (frisk) offer('E', 'le fouiller', () => { g.loot.start(frisk); });
    if (bootTo) offer('E', g.bootBodies.count(bootTo) > 1 ? `sortir un corps du coffre (${g.bootBodies.count(bootTo)})` : 'sortir le corps du coffre', () => { this.bootTo = null; g.bootBodies.unload(bootTo); });
    if (armBoot) offer('E', 'ouvrir le coffre (armes)', () => { this.armBootTo = null; g.armory.open(armBoot); });
    if (this.caseHeld) offer('E', 'ouvrir la valise', () => { g.suitcases.open(this.caseHeld); });
    if (caseTo) offer('E', 'arracher la valise', () => { this.caseTo = null; g.suitcases.snatch(caseTo); }, weak);
    if (pocket) offer('E', 'faire les poches', () => { g.pickpocket.start(pocket); }, weak);
    if (bench) offer('E', 's’asseoir', () => this.startSit(bench), weak);
    if (gunTo) offer('G', 'lui arracher son arme', () => this.startWrest(gunTo));
    // Talking to passers-by: B greets (« Bonjour », a wave), G provokes (a
    // gesture), right up against someone in front: a shove with both hands.
    const social = !g.interior && !this.dead && !aiming && !photo;
    if (social && this.speed < 0.3) {
      if ((this.talkScan = (this.talkScan || 0) - dt) <= 0) { this.talkScan = 0.4; this.talkTo = g.peds.addressee(); }
      const near = this.talkTo && !g.police.wanted ? dist(this.talkTo.x, this.talkTo.z, this.x, this.z) : 9;
      if (near < 4) { g.hud.offer('B', 'saluer', true); g.hud.offer('G', near < 1.45 ? 'bousculer' : 'provoquer', true); }
    } else this.talkTo = null;
    for (const o of offers) if (o.text) { if (o.text.includes(' : ')) g.hud.help(o.text); else g.hud.offer(o.key, o.text, o.weak); }
    const talking = g.missions.talking();
    for (const key of ['F', 'E', 'G']) {
      const code = 'Key' + key, alt = key === 'F' && !talking && input.hit('Enter');
      if (!input.hit(code) && !alt) continue;
      // (another place's offer on that key, shown last frame, comes before a weak one)
      const other = g.hud.offeredBy(key);
      for (const o of offers) {
        if (o.key !== key || (o.weak && other)) continue;
        if (o.act() === false) continue;
        input.take(code); if (alt) input.take('Enter');
        if (o.stop) return;
        break;
      }
    }
    if (input.hit('KeyH') && !g.interior && !this.dead) {
      if (!g.hud.offeredBy('H')) { input.take('KeyH'); g.taxi.hail(); }
    } else if (input.hit('KeyG') && !g.interior && !photo && g.carry && (g.carry.held || !g.hud.offeredBy('G')) && g.carry.key(this)) {
      return;
    } else if ((input.hit('KeyB') || (input.hit('KeyG') && !g.hud.offeredBy('G'))) && social) {
      const kind = input.hit('KeyB') ? 'greet' : 'taunt';
      input.take('KeyB'); input.take('KeyG');
      const sv = kind === 'taunt' ? g.peds.shoveTarget(this) : null;
      if (sv) { this.heading = Math.atan2(sv.x - this.x, sv.z - this.z); this.gest = 'shove'; this.gestT = 0.5; this.speed = 0; this.vx = this.vz = 0; g.peds.shoved(sv, this); return; }
      const p = g.peds.address(kind);
      if (p) this.heading = Math.atan2(p.x - this.x, p.z - this.z);
      this.gest = kind === 'greet' ? 'hail' : 'talk'; this.gestT = kind === 'greet' ? 1.1 : 1.6;
    }
    if (this.gestT > 0) this.gestT -= dt;
    // Animation.
    let anim = this.speed > 4.5 ? 'run' : 'walk';
    const w = WEAPONS[this.weapon];
    this.h.gun.visible = !w.melee || !!w.gun;
    this.h.setGun(gunKind(this, w));
    if (inCover) anim = g.cover.dash ? 'run' : this.crouch ? 'cover' : 'idle';
    if (this.shield) anim = 'aim';
    if (g.burglary && g.burglary.carry && (anim === 'walk' || anim === 'run' || anim === 'idle')) anim = 'carry';
    if (g.carry && g.carry.held && (anim === 'walk' || anim === 'run' || anim === 'idle' || anim === 'aim')) { anim = 'carry'; this.h.gun.visible = false; }
    this.h.blind = inCover && this.crouch && g.cover.blindT > 0 ? (g.cover.active.low ? 0 : g.cover.side) : null;
    if (aiming) anim = 'aim';
    if (this.guard) anim = 'guard';
    // (the jerrycan tipped, petrol running from the spout)
    if (w.pour && g.fuel.pouring && !inCover) anim = 'pour';
    // Reloading: the gun comes down, the left hand fetches a magazine.
    const rl = g.weapons.reloadT > 0 && !w.melee && !inCover ? 1 - g.weapons.reloadT / (g.weapons.reloadDur || 1.1) : -1;
    if (rl >= 0) anim = 'reload';
    if (this.punchT > 0) anim = this.stomp ? 'stomp' : w.swing === 'bat' ? 'swing' : w.swing === 'stab' ? 'stab' : 'punch';
    if (this.gestT > 0 && this.speed < 0.8 && anim !== 'aim' && anim !== 'guard' && this.punchT <= 0 && rl < 0) { anim = this.gest; this.h.gun.visible = false; }
    if (photo) { anim = photo.selfie ? 'selfie' : 'photo'; this.h.gun.visible = false; }
    this.h.air = this.y > 0.03 && !(this.onCar && this.vy === 0);
    if (this.h.air && !aiming && this.punchT <= 0) anim = 'jump';
    // (up on a car that moves: legs braced, arms out)
    if (this.onCar && this.onCar.speed > 1.2 && (anim === 'walk' || anim === 'run' || anim === 'idle')) {
      anim = 'surf'; this.h.surfLat = this.onCar.latG || 0; this.h.surfLon = this.onCar.lonG || 0;
    }
    this.h.strafeYaw = inCover ? 0 : this.strafeYaw || 0;
    this.h.animate(dt, this.speed, anim, anim === 'reload' ? rl : this.punchT > 0 ? 1 - this.punchT / (this.punchDur || 0.3) : 0);
    this.gaze(dt, anim);
    this.h.root.position.set(this.x, this.y, this.z);
    leanPose(this.h.root, this.heading, this.lean);
  }

  glanceAt(x, z, t = 1.6) {
    if (Math.abs(wrapAngle(Math.atan2(x - this.x, z - this.z) - this.heading)) > 2) return; // (not right behind him)
    this.glance = { x, z, t };
  }

  // Where he looks (GTA style): where the camera looks, turned with it;
  // brought round in front of him, at the camera; at someone he talks to.
  // Not while aiming, fighting or in a pose of his own.
  gaze(dt, anim) {
    const g = this.game, cam = g.camera.position;
    let want = 0;
    if ((anim === 'idle' || anim === 'walk' || anim === 'run' || anim === 'hail' || anim === 'talk') && !g.cam.fp) {
      // (a voice or a horn close by draws the eyes for a moment)
      if (this.glance && (this.glance.t -= dt) <= 0) this.glance = null;
      const t = this.glance || (this.talkTo && this.speed < 0.5 && dist(this.talkTo.x, this.talkTo.z, this.x, this.z) < 4 ? this.talkTo : null);
      let rel;
      if (t) rel = wrapAngle(Math.atan2(t.x - this.x, t.z - this.z) - this.heading);
      else {
        rel = wrapAngle(Math.atan2(this.x - cam.x, this.z - cam.z) - this.heading);
        if (Math.abs(rel) > 1.75) rel = wrapAngle(rel + Math.PI);
      }
      want = clamp(rel, -1.05, 1.05) * (this.speed > 4.5 ? 0.5 : 1);
    }
    this.gazeY = (this.gazeY || 0) + (want - (this.gazeY || 0)) * Math.min(1, dt * 5);
    this.h.head.rotation.y += this.gazeY * 0.8;
    this.h.lookY = this.gazeY; // (the avatar's head and neck, motion capture modes)
  }
}

// Where one sits on a bench (two places, 0.45 m either side of its middle)
// or a café chair (its slot), and the spot beside it to get up to: as
// peds.findBench does for the passers-by.
function seatOf(b, slot) {
  if (b.slots) { const q = b.slots[slot]; return { x: q.x, z: q.z, h: q.h, ax: q.ax, az: q.az }; }
  const ry = b.ry || 0, ox = slot ? 0.45 : -0.45;
  const x = b.x + ox * Math.cos(ry) - 0.02 * Math.sin(ry), z = b.z - ox * Math.sin(ry) - 0.02 * Math.cos(ry);
  return { x, z, h: ry, ax: x + Math.sin(ry) * 0.7, az: z + Math.cos(ry) * 0.7 };
}

const _eye = new THREE.Vector3();
const _rollQ = new THREE.Quaternion(), _rollA = new THREE.Vector3(), _rollP = new THREE.Vector3();

// Third-person camera: orbit on foot, chase behind cars, collision with facades.
export class CameraRig {
  constructor(game, camera) {
    this.game = game;
    this.camera = camera;
    this.yaw = Math.PI;
    this.pitch = 0.18;
    this.dist = 4.4;
    this.lookTimer = 0;
    this.shake = 0;
    this.fov = 62;
    this.pos = new THREE.Vector3();
    // Which shoulder the view looks over (1 right, −1 left), chosen with
    // the middle button or Z/W; sideK eases between the two, and a wall
    // right against the chosen shoulder while aiming swaps it for a moment.
    this.shoulder = 1; this.sideK = 1; this.wallSwap = false; this.wallT = 0;
  }


  // The shoulder the view looks over: swapped by hand, and on foot while
  // aiming swapped for the time a wall stands right against it (checked
  // every 0.15 s along the grid).
  shoulderSide(dt, target, rx, rz, side) {
    const g = this.game, pl = g.player, input = g.input;
    const ph = g.phone && g.phone.camera;
    if (!ph && !pl.dead && ((input.clicked & 2) || input.hit('KeyZ'))) {
      this.shoulder = -this.shoulder; this.wallSwap = false;
      if (!this.shoulderTold) { this.shoulderTold = true; g.hud.toast('Épaule changée (clic molette ou W)'); }
    }
    const aiming = input.aiming() && !pl.vehicle && pl.weapon !== 'fists' && !ph;
    if ((this.wallT -= dt) <= 0) {
      this.wallT = 0.15;
      if (aiming && Math.abs(side) > 0.3) {
        const s = this.shoulder;
        const near = g.grid.rayDistance(target.x, target.z, -rx * s, -rz * s, 1.2, 0.15, (t) => t === T.BUILD);
        const far = near < 0.9 ? g.grid.rayDistance(target.x, target.z, rx * s, rz * s, 1.2, 0.15, (t) => t === T.BUILD) : 0;
        this.wallSwap = near < 0.9 && far > 1.1;
      } else this.wallSwap = false;
    }
    const want = this.wallSwap ? -this.shoulder : this.shoulder;
    this.sideK += (want - this.sideK) * Math.min(1, dt * 7);
    return this.sideK;
  }

  // A shot's kick: the view climbs (pitch down is up here) and wanders.
  // Gamepad aiming (left trigger): the sights settle on the nearest person
  // in front, threats first, and follow them while the trigger is held; a
  // hard flick of the stick lets go. (The mouse aims freely.)
  lockOn(dt, look) {
    const g = this.game, pl = g.player, input = g.input, pad = input.pad;
    const on = pad && pad.buttons[6]?.pressed && !pl.vehicle && !pl.dead && pl.weapon !== 'fists' && !(g.combat && g.combat.scoped);
    if (!on) { this.lock = null; this.lockTried = false; return; }
    if (Math.abs(look.dx) > 0.09 || Math.abs(look.dy) > 0.09) { this.lock = null; this.lockCd = 0.5; }
    this.lockCd = Math.max(0, (this.lockCd || 0) - dt);
    let t = this.lock;
    if (t && (t.dead || t.removed || t.inVehicle || dist(t.x, t.z, pl.x, pl.z) > 40 || !g.grid.lineOfSight(pl.x, pl.z, t.x, t.z))) t = this.lock = null;
    if (!t && this.lockCd <= 0 && !this.lockTried) {
      // Picked once per pull of the trigger.
      this.lockTried = true;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      let best = null, bs = Infinity;
      for (const p of g.peds.list) {
        if (p.dead || p.removed || p.inVehicle || p.rag || p.ally) continue;
        const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
        if (d > 32 || d < 0.8) continue;
        const ang = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1));
        if (ang > 0.4) continue;
        if (!g.grid.lineOfSight(pl.x, pl.z, p.x, p.z)) continue;
        const threat = p.brain || p.state === 'chase' || (p.cop && g.police.wanted > 0) || p.gunman ? 0.35 : 0;
        const sc = ang + d * 0.008 - threat;
        if (sc < bs) { bs = sc; best = p; }
      }
      t = this.lock = best;
    }
    if (!t) return;
    // Aim at the chest: the camera looks along -(sin yaw, cos yaw).
    // (from the shoulder the camera looks over)
    const ox = pl.x + Math.cos(this.yaw) * 0.75 * this.sideK, oz = pl.z - Math.sin(this.yaw) * 0.75 * this.sideK;
    const dx = t.x - ox, dz = t.z - oz, d = Math.hypot(dx, dz) || 1;
    this.yaw = dampAngle(this.yaw, Math.atan2(-dx, -dz), 14, dt);
    this.pitch = lerp(this.pitch, clamp(Math.atan2(1.55 - (t.downed ? 0.35 : t.crouch ? 0.9 : 1.25), d) + 0.04, -0.4, 0.6), Math.min(1, dt * 10));
  }

  // Through his eyes: from the head of the rig (so the walk and the car's
  // sway move the view), a little in front of the face so the head itself
  // stays behind the lens; arms, gun and the car's cabin are in view.
  firstPerson(dt) {
    const g = this.game, pl = g.player, input = g.input, cam = this.camera, v = pl.vehicle;
    if (!this.fpOn) {
      this.fpOn = true; cam.near = 0.04; cam.updateProjectionMatrix();
      this.eye = null;
      if (this.hidPlayer) { pl.h.root.visible = true; this.hidPlayer = false; }
    }
    // The car's own shell from inside: its faces point out, so draw both sides.
    const shell = v ? this.shellOf(v) : null;
    if (shell !== this.fpShell) {
      if (this.fpShell) for (const m of this.fpShell) m.side = THREE.FrontSide;
      if (shell) for (const m of shell) m.side = THREE.DoubleSide;
      this.fpShell = shell || null;
    }
    if (!v) this.fpCar = null;
    const aiming = input.aiming() && pl.weapon !== 'fists' && !v;
    // (a red dot: the view closes in further)
    const dot = aiming && pl.ammo[pl.weapon] && pl.ammo[pl.weapon].sight;
    let fov = aiming ? (dot ? 40 : 52) : 72;
    if (v) {
      // Looking ahead unless the mouse looks about.
      const sp = v.speed;
      if (this.lookTimer <= 0) {
        const back = v.forwardSpeed < -1 ? v.heading : v.heading + Math.PI;
        this.yaw = dampAngle(this.yaw, back, 4, dt);
        this.pitch = lerp(this.pitch, 0.08, dt * 3);
      }
      fov = 70 + Math.min(sp, 50) * 0.18;
    } else if (!pl.busy && !pl.vault && !pl.choke && !pl.cuffed && !pl.surrender) {
      // The body turns with the view.
      pl.heading = dampAngle(pl.heading, this.yaw + Math.PI, pl.speed > 0.5 ? 14 : 8, dt);
    }
    this.pitch = clamp(this.pitch, -1.1, 1.1);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const h = pl.h, e = _eye;
    h.head.updateWorldMatrix(true, false);
    h.head.getWorldPosition(e);
    // (eyes in front of the head bone; in a car, the head held steadier)
    const hf = v ? Math.sin(v.heading) : fx, hz = v ? Math.cos(v.heading) : fz;
    // (in a car a little higher and further back: the bonnet in view over
    // the wheel, as a driver sits up to see the road)
    const ef = 0.13;
    e.x += hf * ef; e.z += hz * ef; e.y += v ? 0.11 : 0.07;
    if (!this.eye) this.eye = e.clone();
    else {
      const k = Math.min(1, dt * (v ? 30 : 22));
      this.eye.x = e.x; this.eye.z = e.z; this.eye.y += (e.y - this.eye.y) * k;
    }
    cam.position.copy(this.eye);
    const hp = reliefAt(pl.x, pl.z);
    this.reliefY = hp;
    cam.position.y += hp;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.5);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.3;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.3;
    }
    cam.lookAt(cam.position.x + fx * cp * 10, cam.position.y - sp * 10, cam.position.z + fz * cp * 10);
    if (this.drunk > 0) {
      this.drunk -= dt;
      const k = Math.min(1, this.drunk / 10);
      cam.rotation.z += Math.sin(g.time * 1.1) * 0.07 * k;
    }
    this.fov = lerp(this.fov, fov, Math.min(1, dt * 6));
    this.dist = 0.1;
    if (Math.abs(cam.fov - this.fov) > 0.05) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }

  // Every opaque material of the car (and the batch copies that draw them).
  shellOf(v) {
    if (this.fpCar === v) return this.fpShell;
    this.fpCar = v;
    const set = new Set(), B = this.game.gfx && this.game.gfx.batcher;
    v.mesh.traverse((o) => {
      const m = o.isMesh && o.material;
      if (!m || Array.isArray(m) || m.transparent) return;
      set.add(m);
      const t = B && m.userData.batchGroup && B.templates.get(m.userData.batchGroup);
      if (t) set.add(t);
    });
    return [...set];
  }

  leaveFp() {
    this.fpOn = false;
    const cam = this.camera;
    cam.near = 0.1; cam.updateProjectionMatrix();
    if (this.fpShell) { for (const m of this.fpShell) m.side = THREE.FrontSide; this.fpShell = null; }
    this.fpCar = null;
    this.dist = 3;
  }

  kick(up, side) {
    this.pitch = clamp(this.pitch - up, -0.6, 1.2);
    this.yaw += side;
    this.recoil = (this.recoil || 0) + up;
  }
  update(dt) {
    const g = this.game, pl = g.player, input = g.input;
    const look = input.look();
    const scoped = !!(g.combat && g.combat.scoped);
    const sens = scoped ? 0.28 : 1;
    if (Math.abs(look.dx) + Math.abs(look.dy) > 0.0001) this.lookTimer = 1.6;
    this.lookTimer -= dt;
    this.yaw -= look.dx * sens;
    this.pitch = clamp(this.pitch + look.dy * sens, -0.6, 1.2);
    this.lockOn(dt, look);
    // A stunt jump in the air: the camera beside its line (stunts.js).
    if (g.stunts && g.stunts.cine && !g.interior) {
      if (this.fpOn) this.leaveFp();
      if (g.stunts.camera(this.camera, dt)) { this.cineWas = true; return; }
    }
    if (this.cineWas) {
      // (back behind the car, as it rolls on)
      this.cineWas = false;
      const v = pl.vehicle;
      if (v) { this.yaw = v.heading + Math.PI; this.pitch = 0.22; this.lookTimer = 0; }
    }
    // Recoil comes back down most of the way, quickly.
    if (this.recoil) {
      const back = this.recoil * (1 - Math.exp(-9 * dt));
      this.recoil -= back;
      this.pitch += back * 0.75;
      if (Math.abs(this.recoil) < 1e-4) this.recoil = 0;
    }
    // V: first-person view (on foot and at the wheel).
    if (input.hit('KeyV') && !pl.dead) { this.fp = !this.fp; g.hud.toast(this.fp ? 'Vue subjective (V pour revenir)' : 'Vue à la troisième personne'); }
    const ph0 = g.phone && g.phone.camera;
    if (this.fp && !scoped && !ph0 && !pl.dead && !pl.roll && !pl.prone && !pl.rag && !pl.getup && !pl.swim && !pl.sky && !pl.dive && !pl.climb && !(pl.vehicle && (pl.vehicle.isBoat || pl.vehicle.def.bike)) && !g.interior) {
      this.firstPerson(dt);
      return;
    }
    if (this.fpOn) this.leaveFp();
    let target, d, height, side = 0, fov = 62;
    if (pl.vehicle) {
      const v = pl.vehicle;
      const sp = v.speed;
      if (this.lookTimer <= 0 && sp > 2) {
        // (reversing for good, not the two metres back of a manoeuvre)
        this.revT = v.forwardSpeed < -1.5 ? (this.revT || 0) + dt : 0;
        const back = this.revT > 1.2 ? v.heading : v.heading + Math.PI;
        this.yaw = dampAngle(this.yaw, back, 3.4, dt);
        this.pitch = lerp(this.pitch, 0.22, dt * 2);
      }
      // C held: a look behind, and straight back ahead.
      const behind = input.key('KeyC') && pl.driveAim === null && !pl.hoseAim;
      if (behind || this.behind) {
        this.yaw = v.heading + (behind ? 0 : Math.PI); this.pitch = 0.2; this.lookTimer = 0;
        this.behind = behind;
      }
      d = 6.5 + Math.min(v.def.len, 12) * 0.6 + Math.min(sp, 40) * 0.05;
      if (v.isHeli) { d += 3 + Math.min(10, v.alt * 0.08); if (this.lookTimer <= 0 && sp <= 2) this.pitch = lerp(this.pitch, 0.3, dt * 1.5); }
      // (off the ground, up a ramp or in the air: the view follows, smoothed
      // so the suspension's bounce does not shake it)
      const vy0 = v.isBoat ? v.y + 0.6 : v.plunge ? v.y : Math.max(0, v.y || 0);
      this.carY = v.isBoat || v.plunge || Math.abs(vy0 - (this.carY || 0)) > 6 ? vy0 : lerp(this.carY || 0, vy0, Math.min(1, dt * 9));
      height = this.carY + 1.3 + v.def.hgt * 0.5;
      target = new THREE.Vector3(v.x, height, v.z);
      fov = 64 + Math.min(sp, 50) * 0.25;
      if (pl.driveAim !== null) {
        // Shooting from it: the view stays where he aims, closer, over the shoulder.
        this.lookTimer = Math.max(this.lookTimer, 0.5);
        d *= 0.7; side = 0.6; fov -= 10;
      } else if (pl.hoseAim) {
        // Working the roof monitor: the view stays where the water goes, a little higher.
        this.lookTimer = Math.max(this.lookTimer, 0.5);
        target.y += 0.9; d *= 0.92;
      }
    } else if (pl.sky) {
      // Falling (parachute.js): behind and above him, looking down the way
      // he goes; farther back under the canopy, to see it too.
      const S = pl.sky, free = S.phase === 'free', sp3 = Math.hypot(S.vx, S.vz, S.vy);
      if (this.lookTimer <= 0) {
        this.yaw = dampAngle(this.yaw, pl.heading + Math.PI, free ? 2.2 : 1.6, dt);
        this.pitch = lerp(this.pitch, free ? 0.5 : 0.12, dt * 1.5);
      }
      d = free ? 5.2 + Math.min(sp3, 60) * 0.035 : 9.5;
      height = free ? 1.0 : 2.6;
      side = 0;
      fov = free ? 64 + Math.min(sp3, 60) * 0.22 : 66;
      target = new THREE.Vector3(pl.x, pl.y + height, pl.z);
    } else if (pl.fish && !(g.phone && g.phone.camera)) {
      // Fishing (fishing.js): over his shoulder, looking down at the water
      // and the float; a little farther back in a fight.
      if (this.lookTimer <= 0) {
        this.yaw = dampAngle(this.yaw, pl.heading + Math.PI + 0.12, 2, dt);
        this.pitch = lerp(this.pitch, pl.fish.st === 'landed' ? 0.12 : 0.3, dt * 2);
      }
      d = pl.fish.st === 'fight' ? 5.4 : pl.fish.st === 'landed' ? 2.6 : 4.6;
      height = 1.7; side = pl.fish.st === 'landed' ? 0.3 : 0.6; fov = 58;
      if (pl.fish.st === 'landed' && this.lookTimer <= 0) this.yaw = dampAngle(this.yaw, pl.heading + 0.9, 2, dt);
      target = new THREE.Vector3(pl.x, pl.y + height, pl.z);
    } else {
      const aiming = input.aiming() && pl.weapon !== 'fists' && !pl.dead;
      const ph = g.phone && g.phone.camera ? g.phone : null;
      d = aiming ? 2.1 : 4.2;
      side = aiming ? 0.75 : 0.35;
      height = 1.55;
      fov = aiming ? (pl.ammo[pl.weapon] && pl.ammo[pl.weapon].sight ? 39 : 50) : 62;
      // Down on the belly: the view comes down low behind him.
      this.proneK = lerp(this.proneK || 0, pl.prone && pl.prone.st !== 'up' ? 1 : 0, Math.min(1, dt * 4));
      if (this.proneK > 0.001) {
        const k = this.proneK;
        height = lerp(height, aiming ? 0.62 : 0.85, k);
        d = lerp(d, aiming ? 1.75 : 3.4, k);
        side = lerp(side, aiming ? 0.42 : 0.3, k);
      }
      if (scoped) { d = 0.1; side = 0.12; height = lerp(1.62, 0.5, this.proneK || 0); fov = 13; }
      if (ph && !ph.selfie) { d = 0.12; side = 0; height = 1.66; fov = ph.zoom; }
      else if (ph) { d = 0.95; side = -0.12; height = 1.6; fov = Math.max(ph.zoom, 50); this.pitch = clamp(this.pitch, -0.25, 0.45); }
      // Walking without touching the mouse, the view comes round behind him
      // by itself, gently (a trackpad: two hands on the keys).
      if (this.lookTimer <= 0 && !aiming && !ph && !scoped && !pl.dead && !pl.rag && !pl.busy && !pl.shield && !pl.strafeYaw && pl.speed > 1.2 && !(g.cover && g.cover.active)) {
        const k = Math.sin(wrapAngle(pl.heading + Math.PI - this.yaw)) * Math.min(1, pl.speed / 4) * Math.min(1, -this.lookTimer * 1.5);
        this.yaw += k * (g.interior ? 0.5 : 0.7) * dt;
      }
      target = new THREE.Vector3(pl.x, pl.y + height, pl.z);
      if (pl.dead) { d = 6; this.yaw += dt * 0.3; }
      // Through the lens, the player's own body is out of the picture.
      const hide = !!(ph && !ph.selfie) || scoped;
      if (hide !== !!this.hidPlayer) { pl.h.root.visible = !hide; this.hidPlayer = hide; }
      if (ph || scoped) { this.dist = d; this.fov = fov; }
    }
    this.dist = lerp(this.dist, d, Math.min(1, dt * 6));
    this.fov = lerp(this.fov, fov, Math.min(1, dt * 5));
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dirX = Math.sin(this.yaw) * cp, dirZ = Math.cos(this.yaw) * cp;
    // Shoulder offset (to the right of the view direction, or the left).
    const rx = -Math.cos(this.yaw), rz = Math.sin(this.yaw);
    side *= this.shoulderSide(dt, target, rx, rz, side);
    const ox = target.x - rx * side, oz = target.z - rz * side;
    // Pull in when a facade is between the player and the camera.
    let dd = this.dist;
    const hor = Math.hypot(dirX, dirZ) || 1;
    // (a helicopter over the roofs looks down past them)
    const free = ((pl.vehicle && pl.vehicle.isHeli) || pl.sky) && target.y > 22 ? dd + 1 : g.grid.rayDistance(ox, oz, dirX / hor, dirZ / hor, dd * cp + 0.6, 0.25, (t) => t === T.BUILD);
    // (in at once so a wall never hides him, back out slowly: passing posts
    // and corners the view no longer jumps to and fro)
    const room = Math.max(0.6, (free - 0.35) / Math.max(cp, 0.2));
    if (this.room === undefined || Math.abs(target.x - this.rx) + Math.abs(target.z - this.rz) > 6) this.room = room;
    this.rx = target.x; this.rz = target.z;
    this.room = room < this.room || this.room >= this.dist ? room : Math.min(room, this.room + (0.8 + this.room) * 1.7 * dt);
    dd = Math.min(dd, this.room);
    const cam = this.camera;
    // On the river the camera may go down to the water; it stays off the quai walls.
    const wet = !!(pl.swim || pl.dive || pl.climb || (pl.vehicle && ((pl.vehicle.isBoat && !pl.vehicle.isHeli) || pl.vehicle.plunge)));
    cam.position.set(ox + dirX * dd, Math.max(wet ? WATER_Y + 0.45 : 0.35, target.y + sp * dd), oz + dirZ * dd);
    if (wet && cam.position.y < 0.6 && !riverAt(cam.position.x, cam.position.z, 0.35)) {
      // (drawn back towards the player until over the water)
      const px = cam.position.x, pz = cam.position.z;
      for (let k = 0.9; k >= 0; k -= 0.1) {
        const x = ox + (px - ox) * k, z = oz + (pz - oz) * k;
        if (riverAt(x, z, 0.35) || k < 0.05) { cam.position.x = x; cam.position.z = z; break; }
      }
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.5);
      cam.position.x += (Math.random() - 0.5) * this.shake;
      cam.position.y += (Math.random() - 0.5) * this.shake;
    }
    if (g.interior) cam.position.y = Math.min(cam.position.y, g.interior.B.H - 0.35);
    // On the slopes (relief.js) the city is drawn raised: so is the camera,
    // by the relief under the player, or under itself where that is higher.
    const hp = g.interior ? 0 : reliefAt(target.x, target.z);
    this.reliefY = g.interior ? 0 : Math.max(hp, reliefAt(cam.position.x, cam.position.z));
    cam.position.y += this.reliefY;
    if (scoped) cam.lookAt(ox - dirX * 30, cam.position.y - sp * 30, oz - dirZ * 30);
    else cam.lookAt(ox, target.y + hp + (pl.vehicle ? 0.4 : 0.1), oz);
    // Through the scope, the rifle breathes (hold Shift to steady it).
    if (scoped) {
      const k = input.sprint() ? 0.15 : 1;
      cam.rotation.x += Math.sin(g.time * 0.83) * 0.0028 * k;
      cam.rotation.y += Math.sin(g.time * 0.57 + 1) * 0.0034 * k;
    }
    // A glass too many: the view sways.
    if (this.drunk > 0) {
      this.drunk -= dt;
      const k = Math.min(1, this.drunk / 10);
      cam.rotation.z += Math.sin(g.time * 1.1) * 0.07 * k;
      cam.rotation.x += Math.sin(g.time * 0.7) * 0.03 * k;
    }
    if (Math.abs(cam.fov - this.fov) > 0.05) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    void wrapAngle;
  }
}
