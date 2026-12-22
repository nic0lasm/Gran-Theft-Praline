// A helicopter the player can fly: a sightseeing machine (« Lyon vu du
// ciel ») parked on its pad on place Bellecour. F next to it: in the right
// seat, the turbine winds up for a few seconds, then
//   Espace climbs, Maj (or Ctrl) comes down, Z/S tilt the nose down and up
//   (forward and back), Q/D turn; let go and it hovers where it is.
// An arcade flight model: the tilt of the rotor disc pushes it along, the
// collective holds its height, the tail swings it round and the body banks
// into the turns. Buildings are solid up to their real roofs (world.roofTops:
// it can land on one, carefully), the ground is where the game's level world
// has it (the slopes are drawn raised round it, relief.js). Hit something
// fast enough and it is damaged; past its health it goes down smoking. The
// rotor's sweep into a facade breaks the blades. Lost in the air (its
// turbine dead, the blades broken, left with nobody at the controls), it is
// heliCrash.js that brings it down: the spin, the fall, the wreck.
// F once landed (or within a jump of the ground) gets out.
//
// It goes through the rest of the game as a boat does (isBoat: not in the
// traffic, not driven by Jolt, the camera following its height), with
// isHeli to tell it apart where the river would mistake it for one.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildHeli } from '../entities/heliModel.js';
import { T } from '../world/grid.js';
import { rand, dist, clamp, lerp } from '../util.js';

export const PAD = { x: -210, z: 558, heading: 0.9 }; // the middle of Bellecour's east half, clear of trees and lamps
const LIFT = 1.07; // root above the ground when on the skids
const BLADE = 4.7; // the rotor's sweep that strikes (the blades reach 5.05)
const HUB = 1.84;
const CEIL = 240;
const SPIN_UP = 0.32; // per second (about three seconds to lift)

const DEF = { name: 'Hélicoptère « Lyon vu du ciel »', the: 'l’hélicoptère', len: 11, wid: 2.4, hgt: 2.6, maxSpeed: 38, health: 900 };

const _v = new THREE.Vector3();

// The body's parts merged by material (the police model is drawn as
// thirty-odd pieces; this one sits in view of the square for long): one
// draw per paint, the rotor and the transparent ones left alone.
function mergeParts(body) {
  const by = new Map();
  for (const o of body.children) {
    if (!o.isMesh || o.material.transparent || o.material.emissive && o.material.emissive.getHex() !== 0 && o.material.emissiveIntensity > 0) continue;
    if (!by.has(o.material)) by.set(o.material, []);
    by.get(o.material).push(o);
  }
  for (const [mat, list] of by) {
    if (list.length < 2) continue;
    const geos = list.map((o) => {
      o.updateMatrix();
      const gg = (o.geometry.index ? o.geometry : o.geometry).clone().applyMatrix4(o.matrix);
      for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal') gg.deleteAttribute(k);
      return gg.index ? gg : gg;
    });
    const indexed = geos.every((gg) => gg.index);
    const merged = mergeGeometries(indexed ? geos : geos.map((gg) => (gg.index ? gg.toNonIndexed() : gg)));
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = true;
    for (const o of list) body.remove(o);
    body.add(m);
  }
}

export class Heli {
  constructor(x, z, heading) {
    this.isBoat = true; // (see above)
    this.isHeli = true;
    this.id = 'h' + Math.floor(rand() * 1e6);
    this.type = 'heli';
    this.def = DEF;
    this.x = x; this.z = z; this.heading = heading; this.y = LIFT;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.pitch = 0; this.roll = 0; this.yawRate = 0;
    this.health = DEF.health; this.maxHealth = DEF.health;
    this.driver = null; this.ai = null; this.dead = false; this.burnTimer = 0;
    this.halfL = 3.2; this.halfW = 1.2; this.radius = 5.2;
    this.rotorK = 0; this.engine = false; this.landed = true;
    this.throttle = 0; this.steerAngle = 0;
    const m = buildHeli({ paint: 0xf1f1ec, stripe: 0x1f6fb8, name: 'LYON VU DU CIEL', nameColor: '#1f6fb8' });
    this.m = m; this.mesh = m.root; this.chassis = m.body;
    m.beam.visible = false;
    mergeParts(m.body);
    // The right-hand seat (the pilot's on these machines), then the left.
    this.seats = [{ x: -0.36, y: -0.2, z: 0.95 }, { x: 0.36, y: -0.2, z: 0.95 }];
    this.sync();
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwdX() { return Math.sin(this.heading); }
  get fwdZ() { return Math.cos(this.heading); }
  get forwardSpeed() { return this.vx * this.fwdX + this.vz * this.fwdZ; }
  get alt() { return this.y - LIFT; }

  sync() {
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.set(0, this.heading, 0);
    this.chassis.rotation.set(this.pitch, 0, this.roll, 'YXZ');
  }

  damage(amount) {
    if (this.dead) return;
    this.health -= amount;
    if (this.health <= 0) { this.health = 0; this.burnTimer = this.burnTimer || 3; }
  }

  dent() {}
  repairBody() {}
  setFlat() {}
  explode() { this.dead = true; this.health = 0; }

  seat(h, idx, dt = 0) {
    const s = this.seats[Math.min(idx, this.seats.length - 1)];
    const r = h.root;
    if (r.parent !== this.chassis) this.chassis.add(r);
    r.visible = true;
    r.rotation.set(0, 0, 0);
    r.position.set(s.x, s.y - 0.5 * r.scale.y, s.z);
    h.steer = idx === 0 ? -this.steerAngle : 0;
    h.animate(dt, 0, idx === 0 ? 'drive' : 'sit');
  }

  doorPoint(side = 1) {
    const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
    const off = this.halfW + 0.9;
    return { x: this.x + rx * off * side, z: this.z + rz * off * side };
  }

  // Shots: the cabin and engine as one ball.
  rayHit(o, d, maxDist) {
    const cx = this.x - o.x, cy = this.y + 0.3 - o.y, cz = this.z - o.z;
    const tc = cx * d.x + cy * d.y + cz * d.z, r = 1.9;
    if (tc < 0) return -1;
    const m2 = cx * cx + cy * cy + cz * cz - tc * tc;
    if (m2 > r * r) return -1;
    const t = tc - Math.sqrt(r * r - m2);
    return t >= 0 && t < maxDist ? t : -1;
  }

  contains(x, z, r = 0) {
    const c = Math.cos(-this.heading), s = Math.sin(-this.heading);
    const lx = x - this.x, lz = z - this.z;
    const px = lx * c + lz * s, pz = -lx * s + lz * c;
    return Math.abs(px) <= this.halfW + r && pz <= 2.4 + r && pz >= -6.9 - r;
  }

  corners() {
    const out = [];
    for (const [a, b] of [[2.4, 0], [0, 1.2], [0, -1.2], [-6.8, 0]]) out.push({ x: this.x + this.fwdX * a + Math.cos(this.heading) * b, z: this.z + this.fwdZ * a - Math.sin(this.heading) * b });
    return out;
  }
}

export class Helis {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.respawnT = 0;
  }

  // Ground under (x, z) for the skids: the street, or a roof (its real height).
  floor(x, z) {
    const w = this.game.world;
    if (w.grid.type(x, z) !== T.BUILD) return 0;
    return w.roofTops ? w.roofTops.top(x, z) : 20;
  }

  reset() {
    for (const h of this.list) this.game.scene.remove(h.mesh);
    this.list.length = 0;
    this.respawnT = 0;
    this.spawn();
  }

  spawn() {
    const g = this.game;
    if (this.list.length || !g.grid) return;
    const h = new Heli(PAD.x, PAD.z, PAD.heading);
    g.scene.add(h.mesh);
    this.list.push(h);
  }

  remove(h) {
    const i = this.list.indexOf(h);
    if (i >= 0) this.list.splice(i, 1);
    this.game.scene.remove(h.mesh);
    h.removed = true;
  }

  // Close enough to climb in?
  near(pl) {
    for (const h of this.list) if (!h.dead && !h.driver && dist(h.x, h.z, pl.x, pl.z) < 4.2 && pl.y < h.y + 1) return h;
    return null;
  }

  board(pl, h) {
    const g = this.game;
    if (!h.playerOwned) {
      h.playerOwned = true;
      g.police.crime(2, pl.x, pl.z, 'theft');
      g.stats.helis = (g.stats.helis || 0) + 1;
    }
    h.driver = 'player';
    pl.vehicle = h; pl.lastVehicle = h;
    pl.vx = pl.vz = 0;
    h.engine = true;
    h.boardT = g.time;
    g.audio.door();
    g.events.emit('enterVehicle', h);
    if (!this.tip) { this.tip = true; g.hud.toast('Hélicoptère : Espace pour monter, Maj pour descendre, Z/S pour piquer et cabrer, Q/D pour tourner. Sans rien toucher, il reste en vol stationnaire. F pour descendre une fois posé.'); }
    // (a parachute under the seat: parachute.js)
    if (g.para) g.para.equip();
  }

  leave(pl, force = false) {
    const g = this.game, h = pl.vehicle;
    if (!h) return;
    // In flight: out of the door, a free fall (parachute.js); the machine
    // left to itself falls.
    if (h.alt > 2.5 && g.para && !pl.dead && !h.exploded && !(h.crash && h.crash.phase !== 'fall')) { this.ditch(pl, h); return; }
    if (!force && h.alt > 2.5) { g.hud.toast('Posez-vous d’abord (Maj pour descendre).'); return; }
    h.driver = null;
    h.engine = false;
    this.leftT = g.time;
    pl.vehicle = null;
    g.scene.add(pl.h.root);
    pl.h.root.rotation.set(0, pl.heading, 0);
    pl.h.root.visible = true;
    const p = h.doorPoint(-1);
    const floor = this.floor(p.x, p.z);
    pl.x = p.x; pl.z = p.z; pl.y = floor > 0 && h.alt < 2.5 && this.floor(h.x, h.z) > 0 ? floor : 0;
    if (g.grid.blocked(pl.x, pl.z) && !(pl.y > 0)) { const q = h.doorPoint(1); pl.x = q.x; pl.z = q.z; }
    if (!(pl.y > 0) && g.grid.blocked(pl.x, pl.z)) g.safeGround.land(pl, 'hélicoptère');
    g.audio.door();
    g.events.emit('exitVehicle', h);
    // (jumped from a little height: a fall)
    if (h.alt > 1.2 && pl.knockDown && !h.crash) { pl.y = 0; if (pl.knockDown({ x: h.vx * 0.5, y: 0.5, z: h.vz * 0.5 }, 1)) pl.hurt(h.alt * 4); }
  }

  ditch(pl, h) {
    const g = this.game;
    h.driver = null;
    h.engine = false;
    h.ditched = h.alt > 15; // (high enough to come down hard)
    this.leftT = g.time;
    pl.vehicle = null;
    g.scene.add(pl.h.root);
    pl.h.root.rotation.set(0, pl.heading, 0);
    pl.h.root.visible = true;
    const p = h.doorPoint(-1);
    pl.x = p.x; pl.z = p.z; pl.y = h.y - 0.5;
    g.audio.door();
    g.events.emit('exitVehicle', h);
    g.para.bail(pl, { x: h.x, z: h.z, vx: h.vx, vz: h.vz, vy: h.vy, heading: h.heading });
  }

  // The player at the controls (player.updateBoating hands over here).
  drive(pl, dt) {
    const g = this.game, input = g.input, h = pl.vehicle;
    const up = input.key('Space') ? 1 : 0, down = input.key('ShiftLeft') || input.key('ShiftRight') || input.key('ControlLeft') ? 1 : 0;
    const ctl = { pitch: input.throttle(), yaw: input.steer(), coll: up - down };
    const impact = this.fly(h, dt, h.dead ? { pitch: 0, yaw: 0, coll: 0 } : ctl);
    if (impact > 3) {
      g.audio.crash(Math.min(30, impact));
      g.cam.shake = Math.min(0.6, impact * 0.04);
      if (impact > 12) pl.hurt((impact - 12) * 1.5);
    }
    pl.x = h.x; pl.z = h.z; pl.y = h.y; pl.heading = h.heading;
    pl.speed = h.speed;
    if ((input.take('KeyF') || (input.hit('Enter') && !g.missions.talking())) && g.time - (h.boardT || 0) > 0.4) this.leave(pl, h.dead);
    if (pl.vehicle) {
      h.seat(pl.h, 0, dt);
      pl.h.gun.visible = false;
      if (h.burnTimer > 0 && !h.dead) g.hud.help('L’hélicoptère est touché ! Posez-vous et sortez (F) !');
      else if (h.rotorK < 0.95 && h.engine && !g.hud.helpLocked) g.hud.help(`Turbine : ${Math.round(h.rotorK * 100)} %`);
      else if (h.landed && !g.hud.helpLocked) g.hud.help('Espace : décoller · F : descendre');
      else if (h.alt > 30 && pl.chute && !g.hud.helpLocked) g.hud.help('F : sauter en parachute');
    }
    g.audio.engine(false, 0, 0);
  }

  // One step of flight; controls { pitch −1..1 (Z: nose down), yaw −1..1
  // (Q: left), coll −1..1 }. Returns the speed of a blow taken (0: none).
  fly(h, dt, c) {
    const g = this.game;
    // Going down for good: heliCrash.js has it.
    if (h.crash) return 0;
    if (!h.landed && (h.dead || (h.ditched && h.alt > 3))) { this.crashOut(h); return 0; }
    h.rotorK = clamp(h.rotorK + (h.engine && !h.dead ? SPIN_UP : -0.25) * dt, 0, 1);
    const lift = h.rotorK > 0.9 ? 1 : 0;
    const air = !h.landed;
    // Tilt: the nose follows the stick, the body banks into a turn.
    const pT = air ? c.pitch * 0.42 : 0;
    h.pitch = lerp(h.pitch, pT, Math.min(1, dt * 2.5));
    h.yawRate = lerp(h.yawRate, (air || lift) ? c.yaw * 1.15 : 0, Math.min(1, dt * 3));
    h.heading += h.yawRate * dt;
    const sp = h.speed;
    const rT = air ? clamp(-h.yawRate * sp * 0.035, -0.5, 0.5) : 0;
    h.roll = lerp(h.roll, rT, Math.min(1, dt * 2.2));
    h.steerAngle = c.yaw * 0.5;
    if (air) {
      // Along: the disc's tilt pushes, the air holds it back.
      const fx = h.fwdX, fz = h.fwdZ, rx = Math.cos(h.heading), rz = -Math.sin(h.heading);
      const a = 9.81 * Math.tan(h.pitch) * h.rotorK * 1.4;
      let vF = h.vx * fx + h.vz * fz, vS = h.vx * rx + h.vz * rz;
      vF += (a - 0.05 * vF - 0.002 * vF * Math.abs(vF)) * dt;
      vS *= Math.exp(-1.4 * dt);
      // (hands off: it settles into a hover)
      if (Math.abs(c.pitch) < 0.05) vF *= Math.exp(-0.35 * dt);
      h.vx = fx * vF + rx * vS; h.vz = fz * vF + rz * vS;
    } else {
      h.vx *= Math.exp(-6 * dt); h.vz *= Math.exp(-6 * dt);
    }
    // Up and down: the collective, or a fall without lift.
    const vyT = h.burnTimer > 0 ? -2.5 + c.coll * 2 : lift ? c.coll * 7 : air ? -9 * (1 - h.rotorK) : 0;
    h.vy = lerp(h.vy, vyT, Math.min(1, dt * 1.8));
    const ox = h.x, oz = h.z, oy = h.y;
    h.x += h.vx * dt; h.z += h.vz * dt; h.y += h.vy * dt;
    if (h.y > CEIL) { h.y = CEIL; h.vy = Math.min(0, h.vy); }
    // Walls: the four points of the machine against the buildings below
    // their roofs (coming down from above onto one: the skids land there).
    let impact = 0;
    for (const p of h.corners()) {
      const top = this.floor(p.x, p.z);
      if (h.y - LIFT >= top - 0.05 || oy - LIFT >= top - 0.05) continue;
      impact = Math.max(impact, h.speed);
      h.x = ox; h.z = oz;
      h.vx *= -0.3; h.vz *= -0.3;
      break;
    }
    // The rotor's sweep against a facade standing higher than it: the
    // blades break, and down it comes.
    if (air && h.rotorK > 0.4) {
      const hy = h.y + HUB;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4, tx = h.x + Math.sin(a) * BLADE, tz = h.z + Math.cos(a) * BLADE;
        if (this.floor(tx, tz) <= hy - 0.2) continue;
        h.dead = true; h.engine = false; h.health = 0;
        this.crashOut(h, { x: tx, z: tz, nx: Math.sin(a), nz: Math.cos(a), y: hy });
        return Math.max(impact, 8);
      }
    }
    // The big wheel on Bellecour in its season: the rim and its cabins (in
    // the plane x = its centre), the A-frame legs; the rotor's sweep counts.
    const W = g.world.bellecour && g.world.bellecour.wheel;
    if (W && W.present && !impact && Math.abs(h.x - W.x) < 7) {
      const dz = h.z - W.z, dy = h.y + 1.8 - W.H;
      const rim = Math.abs(h.x - W.x) < 4.5 && Math.hypot(dy, dz) < W.R + 2.6;
      const legs = h.y < W.H && Math.abs(dz) < 12 * (1 - h.y / W.H) + 2.5;
      if (rim || legs) {
        impact = Math.max(impact, h.speed + Math.abs(h.vy));
        h.x = ox; h.z = oz; h.y = oy;
        h.vx *= -0.3; h.vz *= -0.3; h.vy *= -0.3;
      }
    }
    // The ground (or a roof) under the skids: the highest under any of its points.
    let fl = this.floor(h.x, h.z);
    for (const p of h.corners()) fl = Math.max(fl, this.floor(p.x, p.z));
    if (h.y - LIFT <= fl) {
      const hit = Math.max(0, -h.vy) + h.speed * 0.4;
      h.y = fl + LIFT;
      if (h.vy < 0) h.vy = 0;
      if (!h.landed && hit > 4.5) impact = Math.max(impact, hit * 1.6);
      h.landed = true;
      h.pitch *= 0.8; h.roll *= 0.8;
    } else if (h.y - LIFT > fl + 0.15) h.landed = false;
    if (impact > 3) h.damage((impact - 3) * 45);
    if (h.burnTimer > 0 && !h.dead) {
      h.burnTimer -= dt;
      if ((h.smokeT = (h.smokeT || 0) - dt) <= 0) { h.smokeT = 0.08; h.mesh.updateMatrixWorld(); g.effects.smoke(h.chassis.localToWorld(_v.set(0, 1.2, -1)), 0.1, 1.4); }
      if (h.landed && (h.burnTimer <= 0 || impact > 8)) this.blowUp(h);
      // (the turbine dies in the air: it comes down spinning, heliCrash.js)
      else if (h.burnTimer <= 0) { h.dead = true; h.engine = false; this.crashOut(h); return impact; }
    }
    if (h.dead && h.landed && !h.exploded) this.blowUp(h);
    if (h.ditched && h.landed) h.ditched = false; // (it was low enough to settle)
    h.sync();
    // The rotor, the blur of its disc, the strobe.
    h.m.rotor.rotation.y += dt * 42 * h.rotorK;
    h.m.disc.material.opacity = 0.16 * h.rotorK;
    h.m.strobeMat.emissiveIntensity = h.rotorK > 0.2 && (g.time % 1.1) < 0.08 ? 6 : 0;
    return impact;
  }

  // Lost in the air: handed over to heliCrash.js (strike: where its rotor
  // met a wall). Whoever is aboard comes down with it.
  crashOut(h, strike = null) {
    const g = this.game;
    if (h.crash) return;
    h.dead = true; h.engine = false; h.landed = false;
    const shot = h.burnTimer > 0 || h.health <= 0;
    const r = g.heliCrash.down({
      x: h.x, y: h.y, z: h.z, vx: h.vx, vy: h.vy, vz: h.vz, yaw: h.heading, pitch: h.pitch, roll: h.roll, w: h.yawRate,
      root: h.mesh, body: h.chassis, rotor: h.m.rotor, disc: h.m.disc, rpm: h.rotorK, src: h, name: 'joueur',
      from: h.driver === 'player' || h.playerOwned ? 'player' : 'npc',
      // (its turbine dead and the tail hit: it spins; left with nobody at
      // the controls, the turbine winding down, it only sinks and drifts)
      tail: shot, power: shot ? 0.7 : h.rotorK * 0.5, powerT: shot ? 2.5 : 4,
      onLand: (rec, k, fl) => this.crashLanded(h, k, fl),
      onBlow: () => { h.exploded = true; },
      onGone: () => { this.remove(h); this.respawnT = h.ditched ? 90 : 600; },
    });
    h.crash = r;
    if (strike) g.heliCrash.strike(r, strike.nx, strike.nz, new THREE.Vector3(strike.x, strike.y, strike.z));
  }

  // Down with the player aboard: thrown out of the wreck, hurt by the blow.
  crashLanded(h, k, fl) {
    const g = this.game, pl = g.player;
    if (pl.vehicle !== h) return;
    this.leave(pl, true);
    if (fl.water) {
      pl.x = h.x; pl.z = h.z; pl.y = fl.y - 0.3; pl.swim = true;
    } else if (fl.roof || g.grid.blocked(pl.x, pl.z)) g.safeGround.land(pl, 'épave d’hélicoptère');
    pl.hurt(k > 7 ? (k - 5) * 9 : 6);
    if (!pl.dead && !fl.water && pl.knockDown) {
      // (his body where he stands now, not in the seat it was drawn in)
      pl.y = 0;
      pl.h.root.position.set(pl.x, 0, pl.z);
      pl.h.root.updateMatrixWorld(true);
      pl.knockDown({ x: h.vx * 0.4, y: 0.6, z: h.vz * 0.4 }, 1);
    }
    if (!pl.dead) g.hud.toast('Sortez de là, ça va exploser !');
  }

  blowUp(h) {
    const g = this.game;
    if (h.exploded) return;
    h.exploded = true; h.dead = true; h.engine = false;
    const p = new THREE.Vector3(h.x, h.y, h.z);
    g.effects.explosion(p);
    if (g.combat) g.combat.blast(p, { radius: 9, dmg: 260, from: h.driver === 'player' ? 'player' : 'npc' });
    for (const o of h.chassis.children) if (o.material && o.material.color && !o.material.transparent) o.material.color.multiplyScalar(0.18);
    const pl = g.player;
    if (pl.vehicle === h) { this.leave(pl, true); pl.hurt(200); }
    this.respawnT = h.ditched ? 90 : 600; // (ditched: the company sends another one soon)
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (!this.list.length) {
      if ((this.respawnT -= dt) <= 0) this.spawn();
      return;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const h = this.list[i];
      if (h.crash) continue; // (heliCrash.js has it, and takes it away)
      // (out of sight beyond 220 m, unless it is the one he flies)
      const far = h.driver !== 'player' && Math.abs(h.x - pl.x) + Math.abs(h.z - pl.z) > 300 && dist(h.x, h.z, pl.x, pl.z) > 220;
      if (h.mesh.visible === far) h.mesh.visible = !far;
      if (h.driver !== 'player') {
        // Nobody at the controls: it winds down and settles (or falls).
        if (h.rotorK > 0 || !h.landed || h.dead) this.fly(h, dt, { pitch: 0, yaw: 0, coll: h.landed ? 0 : -1 });
        // A wreck far from the player is taken away; the pad gets a new one.
        if (h.dead && dist(h.x, h.z, pl.x, pl.z) > 150) this.remove(h);
        // (left far off, unbroken: back on its pad later)
        else if (!h.dead && h.playerOwned && h.landed && dist(h.x, h.z, pl.x, pl.z) > 400 && dist(h.x, h.z, PAD.x, PAD.z) > 30) this.remove(h);
      }
    }
    // The turbine and rotor, heard round it (the police and news machines
    // have the same sound: theirs wins while they are about).
    const h = pl.vehicle && pl.vehicle.isHeli ? pl.vehicle : this.list[0];
    if (h && !(g.police.heli) && !(g.news && g.news.heli) && g.audio.heli) {
      const d = Math.hypot(dist(h.x, h.z, pl.x, pl.z), h.y - (pl.y || 0));
      g.audio.heli(h.rotorK * clamp(1 - (d - 8) / 260, 0, 1) * (pl.vehicle === h ? 0.75 : 1), Math.min(1, h.speed / 30 + h.rotorK * 0.3));
    }
    // On foot next to one: F to get in. (and not through its cabin)
    if (!pl.vehicle && !pl.dead && !pl.rag && !pl.sky && !g.interior) {
      for (const hh of this.list) {
        if (hh.crash || hh.alt > 2 || !hh.contains(pl.x, pl.z, 0.25)) continue;
        const ux = pl.x - hh.x, uz = pl.z - hh.z, rx = Math.cos(hh.heading), rz = -Math.sin(hh.heading);
        const side = ux * rx + uz * rz >= 0 ? 1 : -1, lat = Math.abs(ux * rx + uz * rz);
        pl.x += rx * side * (hh.halfW + 0.26 - lat); pl.z += rz * side * (hh.halfW + 0.26 - lat);
      }
      const n = this.near(pl);
      if (n && g.time - (this.leftT || 0) > 0.4) {
        if (!g.hud.helpLocked) g.hud.help('F : piloter l’hélicoptère');
        if (g.input.take('KeyF')) this.board(pl, n);
      }
    }
  }
}
