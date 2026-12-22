// Into the river: a car thrown hard at a quai's parapet or a bridge's
// balustrade does not stop dead against it. The kerb kicks its nose up,
// it rides over the coping in a shower of stone chips, drops the four or
// five metres to the Rhône or the Saône nose first and goes in with a great
// sheet of water. It floats for a few seconds, the bonnet going under
// first, bubbles round it, then sinks to the bed, its lamps dying as the
// water reaches them.
// Whoever is inside gets out through the door or, once the cabin is under,
// forces the window and swims up (F); left in too long, one drowns.
// Strangers swim for the wall; Jo swims off and finds him later. The
// passers-by run to the parapet with their phones out.
//
// While it lasts the car belongs to this system (v.plunge): out of the
// physics engine, the traffic, the police's driving and the car-to-car
// collisions; its pose is written here.

import * as THREE from 'three';
import { T } from '../world/grid.js';
import { WATER_Y, isWater } from '../world/riverScene.js';
import { Humanoid } from '../entities/humanoid.js';
import { clamp, dist, rand } from '../util.js';

const MIN_SPEED = 9; // m/s along the car's path
const MIN_INTO = 8; // m/s of it straight at the wall
const FLOAT_T = 7; // s afloat (a van: longer)
const BED = WATER_Y - 5.2; // the river's bed under the quais
const ROOF = 1.25; // car top above its origin (the cabin floods past it)
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const STONE = new THREE.Color(0xc9bfa8);
const blocks = (t) => t === T.OBST || t === T.WATER || t === T.BUILD;

export class Plunge {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.tip = false;
    this.why = null; // (why the last car at a wall did not go over: tests)
  }

  reset() {
    const g = this.game;
    for (const P of this.list) if (!P.v.removed && P.v !== g.player.vehicle) this.finish(P);
    this.list.length = 0;
  }

  // Before the physics step: any car about to strike a wall with the river
  // behind it goes over instead.
  probe() {
    const g = this.game;
    if (g.interior || !g.river || !g.grid) return;
    const grid = g.grid;
    for (let i = 0; i < g.vehicles.length; i++) {
      const v = g.vehicles[i];
      // (most stand or crawl: the cheap test first, |vx| + |vz| ≥ the speed)
      if (Math.abs(v.vx) + Math.abs(v.vz) < MIN_SPEED) continue;
      if (v.plunge || v.isBoat || v.isHeli || v.removed || v.def.bike || v.def.bus || v.towBy || v.towMove || v.parkMove || v.dead) continue;
      const sp = v.speed;
      if (sp < MIN_SPEED) continue;
      const ux = v.vx / sp, uz = v.vz / sp;
      // (the nose and its two corners, a little ahead along the path: a
      // car coming in at a slant strikes with a corner first)
      const fx = v.fwdX, fz = v.fwdZ, ahead = 0.5 + sp * 0.05;
      let hit = false;
      for (let s = -1; s <= 1 && !hit; s++) {
        const px = v.x + fx * v.halfL + fz * v.halfW * s + ux * ahead, pz = v.z + fz * v.halfL - fx * v.halfW * s + uz * ahead;
        const t = grid.type(px, pz);
        hit = t === T.OBST || t === T.WATER;
      }
      if (hit) this.tryStart(v, ux, uz, sp);
    }
  }

  // The wall's line from three rays (ahead, and either side of it), the
  // water beyond, a clear place to come down.
  tryStart(v, ux, uz, sp) {
    const g = this.game, grid = g.grid;
    const ray = (a) => {
      const c = Math.cos(a), s = Math.sin(a), dx = ux * c - uz * s, dz = ux * s + uz * c;
      const d = grid.rayDistance(v.x, v.z, dx, dz, 14, 0.2, blocks);
      if (d >= 14) return null;
      const x = v.x + dx * (d + 0.25), z = v.z + dz * (d + 0.25);
      const ty = grid.type(x, z);
      return ty === T.BUILD ? null : { x, z };
    };
    const P0 = ray(0);
    if (!P0) return (this.why = 'mur'), false;
    const A = ray(0.35), B = ray(-0.35);
    let nx = ux, nz = uz;
    if (A && B) {
      const tx = A.x - B.x, tz = A.z - B.z, l = Math.hypot(tx, tz);
      if (l > 0.5) { nx = -tz / l; nz = tx / l; if (nx * ux + nz * uz < 0) { nx = -nx; nz = -nz; } }
    }
    const into = v.vx * nx + v.vz * nz;
    if (into < MIN_INTO) return (this.why = 'angle'), false;
    // Water just past the wall (a parapet is under a metre thick, a
    // balustrade less; a building or a barge's deck is not the river).
    let wd = 0;
    for (const k of [0.6, 1.2, 2, 3, 4.5]) if (isWater(P0.x + nx * k, P0.z + nz * k)) { wd = k; break; }
    if (!wd) return (this.why = 'pas d’eau'), false;
    // Where it comes down (a second and a half on, slowed by the blow).
    const tvx = v.vx - nx * into, tvz = v.vz - nz * into;
    const out = into * 0.8, fall = 1.5;
    const lx = P0.x + nx * out * fall + tvx * 0.85 * fall, lz = P0.z + nz * out * fall + tvz * 0.85 * fall;
    if (!isWater(lx, lz) || !isWater((P0.x + lx) / 2 + nx * 1.5, (P0.z + lz) / 2 + nz * 1.5)) return (this.why = 'chute'), false;
    for (const o of g.river.obstacles()) if (dist(o.x, o.z, lx, lz) < Math.max(o.halfW, o.halfL) + 3.5) return (this.why = 'obstacle'), false;
    for (const b of g.river.boats) if (!b.removed && dist(b.x, b.z, lx, lz) < Math.max(b.halfW, b.halfL) + 3) return (this.why = 'bateau'), false;
    this.start(v, P0, nx, nz, out, tvx * 0.85, tvz * 0.85, (P0.x - v.x) * nx + (P0.z - v.z) * nz);
    return true;
  }

  start(v, P0, nx, nz, out, tvx, tvz, d0 = v.halfL + 0.4) {
    const g = this.game, pl = g.player;
    if (g.bodies && g.bodies.dyn) g.bodies.dyn.demote(v);
    const y0 = v.y || 0;
    // A hop that carries the sills over the coping (about a metre up as the
    // back half crosses the wall): the faster, the flatter.
    const tm = (Math.max(0.12, d0) + v.halfL) / Math.max(5, out);
    const vy = clamp((1.05 + 4.905 * tm * tm) / tm, 3, 6);
    const P = {
      v, ph: 'air', t: 0, wall: { x: P0.x, z: P0.z, nx, nz },
      x: v.x, y: y0, z: v.z, vx: nx * out + tvx, vz: nz * out + tvz, vy,
      heading: v.heading, yawR: rand.range(-0.35, 0.35) + clamp((tvx * nz - tvz * nx) * 0.02, -0.3, 0.3),
      nd: 0, roll: 0, rollR: rand.range(-0.5, 0.5),
      sink: 0, floatT: FLOAT_T * (v.def.van ? 1.5 : 1) * rand.range(0.85, 1.2), scraped: false,
      who: [], under: 0, bubT: 0, glugT: 0, deadT: 0,
      player: pl.vehicle === v,
    };
    // Who is inside, and when each gets out.
    const add = (p, jo) => { if (p && p !== 'player' && p.h && !p.dead && !P.who.some((w) => w.p === p)) P.who.push({ p, jo, at: rand.range(0.9, 3.2), out: false }); };
    const jo = g.partner && g.partner.p;
    add(v.driver, v.driver === jo);
    for (const c of v.crew || []) if (c.inVehicle === v) add(c, c === jo);
    if (jo && jo.inVehicle === v) add(jo, true);
    if (v.ai && !v.police) v.ai = null;
    v.plunge = P;
    v.vx = v.vz = 0;
    v.q = v.q || new THREE.Quaternion();
    this.pose(P);
    this.list.push(P);
    // The blow on the kerb and the coping.
    g.audio.crash(0.9, v.x, v.z);
    v.dent(v.x + v.fwdX * v.halfL, v.z + v.fwdZ * v.halfL, 9, true);
    if (P.player) {
      g.cam.shake = Math.max(g.cam.shake, 0.6);
      g.stats.plunges = (g.stats.plunges || 0) + 1;
    }
    return P;
  }

  pose(P) {
    const v = P.v;
    v.x = P.x; v.y = P.y; v.z = P.z; v.heading = P.heading;
    v.vx = P.vx; v.vz = P.vz;
    _e.set(P.nd, P.heading, P.roll);
    v.q.setFromEuler(_e);
    v.upY = Math.cos(P.nd) * Math.cos(P.roll);
    v.sync();
  }

  update(dt) {
    const g = this.game;
    if (!this.list.length) return;
    const pl = g.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const P = this.list[i], v = P.v;
      if (v.removed) { this.list.splice(i, 1); continue; }
      P.t += dt;
      if (P.ph === 'air') this.air(P, dt);
      else this.water(P, dt);
      this.pose(P);
      // The people inside.
      for (const w of P.who) if (!w.out && P.ph !== 'air' && P.t - P.inT > w.at) this.swimOut(P, w);
      // Gone under for good: out of the game a while later.
      if (P.ph === 'bed' && v !== pl.vehicle) {
        P.deadT += dt;
        const far = dist(v.x, v.z, pl.x, pl.z) > 140;
        if (P.deadT > 25 || far) { this.finish(P); this.list.splice(i, 1); }
      }
    }
  }

  air(P, dt) {
    const g = this.game, v = P.v;
    P.vy -= 9.81 * dt;
    P.x += P.vx * dt; P.z += P.vz * dt; P.y += P.vy * dt;
    P.heading += P.yawR * dt;
    // Nose up off the kerb, then down as the rear wheels clip the coping.
    P.nd = clamp(-0.8 * P.t + 0.95 * P.t * P.t, -0.25, 0.8);
    P.roll += P.rollR * dt * 0.5;
    // Over the coping: stone chips and sparks.
    const W = P.wall, over = (P.x - W.x) * W.nx + (P.z - W.z) * W.nz;
    if (!P.scraped && over > -0.3) {
      P.scraped = true;
      const E = g.effects;
      if (!E.frag) E.initDebris();
      for (let k = 0; k < 14; k++) {
        E.piece(E.frag, W.x + rand.range(-1, 1) * W.nz, 0.95, W.z - rand.range(-1, 1) * W.nx, -W.nx * 0.8, -W.nz * 0.8, 0, 0, 4, STONE, rand.range(0.05, 0.16), 0);
      }
      E.metalSparks(_p.set(W.x, 1, W.z), new THREE.Vector3(-W.nx, 0, -W.nz), 12);
      g.audio.impact('metal', W.x, W.z, 0.8);
      g.audio.crash(0.6, W.x, W.z);
      // (the clip first: the crowd's phones would post a plain car stunt)
      if (g.viral && P.player) g.viral.filmed('river', v.x, v.z);
      g.peds.spectate(W.x, W.z, 45, 5, 4);
    }
    if (P.y <= WATER_Y + 0.35) this.hit(P);
  }

  hit(P) {
    const g = this.game, v = P.v, pl = g.player;
    P.ph = 'float'; P.inT = P.t;
    const k = clamp(Math.hypot(P.vx, P.vz, P.vy) / 9, 0.8, 1.8);
    P.vy *= 0.25; P.vx *= 0.3; P.vz *= 0.3;
    const R = g.river;
    R.splash(v.x + v.fwdX * v.halfL * 0.6, v.z + v.fwdZ * v.halfL * 0.6, 1.6 * k);
    R.splash(v.x, v.z, 1.2 * k);
    v.crackScreen();
    if (P.player) {
      g.cam.shake = Math.max(g.cam.shake, 0.9);
      pl.hurt(rand.range(4, 10));
      g.audio.engine(false, 0, 0);
      if (!this.tip) { this.tip = true; g.hud.toast('À l’eau ! F : sortez de la voiture avant qu’elle coule, puis nagez vers une échelle (E).'); }
    }
    // The crowd at the parapet.
    this.witness(P);
    // His own car: at the bottom of the river now.
    if (v.personal && g.myCar && g.myCar.v === v) {
      g.myCar.v = null; v.personal = false;
      if (g.myCar.rec) g.myCar.rec.wrecked = true;
      g.hud.toast('Votre voiture est au fond de l’eau. Sami peut vous en livrer une identique (assurance).');
    }
  }

  witness(P) {
    const g = this.game, W = P.wall;
    let n = 0;
    for (const p of g.peds.list) {
      if (n >= 2 || p.dead || p.cop || p.inVehicle || p.persistent || p.brain || p.managed || p.rag || p.removed) continue;
      const d = dist(p.x, p.z, W.x, W.z);
      if (d > 30 || !g.grid.lineOfSight(p.x, p.z, W.x, W.z)) continue;
      if (g.speech.say(p, n ? 'plungeCall' : 'plungeSeen', { force: true })) n++;
    }
  }

  water(P, dt) {
    const g = this.game, v = P.v, R = g.river;
    // Slowed by the water, carried by the current, kept off the walls.
    const fl = R.flowAt(P.x, P.z);
    const drag = Math.exp(-1.4 * dt);
    P.vx = P.vx * drag + fl.x * 0.35 * dt; P.vz = P.vz * drag + fl.z * 0.35 * dt;
    const nx = P.x + P.vx * dt, nz = P.z + P.vz * dt;
    if (isWater(nx + v.fwdX * v.halfL, nz + v.fwdZ * v.halfL) && isWater(nx - v.fwdX * v.halfL, nz - v.fwdZ * v.halfL)) { P.x = nx; P.z = nz; } else { P.vx = P.vz = 0; }
    P.heading += P.yawR * dt * 0.3;
    P.yawR *= Math.exp(-0.8 * dt);
    const ft = P.t - P.inT;
    let ty, ndT, rollT;
    if (P.ph === 'float') {
      // Afloat, the engine's weight pulling the bonnet under.
      const k = clamp(ft / P.floatT, 0, 1);
      P.sink = k * k * 0.7;
      ty = WATER_Y - 0.65 - P.sink + Math.sin(P.t * 1.9) * 0.05 * (1 - k);
      ndT = 0.22 + 0.3 * k;
      rollT = Math.sin(P.t * 1.3) * 0.05 + P.rollR * 0.08;
      P.vy += ((ty - P.y) * 7 - P.vy * 2.6) * dt;
      P.y += P.vy * dt;
      if (k >= 1) { P.ph = 'sink'; P.vy = -0.2; g.audio.splash(0.35); }
    } else if (P.ph === 'sink') {
      P.vy = Math.max(-1.3, P.vy - 0.6 * dt);
      P.y += P.vy * dt;
      ndT = 0.6; rollT = P.rollR * 0.15;
      if (P.y <= BED) { P.y = BED; P.ph = 'bed'; P.vx = P.vz = 0; }
    } else {
      ndT = 0.12; rollT = P.rollR * 0.1;
    }
    P.nd += (ndT - P.nd) * Math.min(1, dt * (P.ph === 'float' ? 1.6 : 0.6));
    P.roll += (rollT - P.roll) * Math.min(1, dt * 1.2);
    // Bubbles: a boil at first, a trickle as it goes down.
    const deep = WATER_Y - (P.y + ROOF);
    // Under: the water in the wiring, the lamps die (else their glow alone
    // would show through the surface, floating shapes of light).
    if (deep > -0.4) {
      if (v.headMat) v.headMat.emissiveIntensity = 0;
      if (v.tailMat) v.tailMat.emissiveIntensity = 0;
      if (v.indMats) for (const m of v.indMats) m.emissiveIntensity = 0;
      if (v.lamps) v.lamps.visible = v.lamps.userData.beams.visible = false;
      v.blink = 0; v.siren = false;
    }
    if ((P.bubT -= dt) <= 0 && deep < 7 && P.ph !== 'bed') {
      // (fewer as it goes deeper: the air is out)
      P.bubT = (P.ph === 'sink' ? 0.22 : 0.45) * (1 + Math.max(0, deep) * 0.5);
      const s = P.ph === 'sink' ? rand.range(0.5, 0.9) : rand.range(0.35, 0.6);
      R.foam.emit(v.x + rand.range(-1.2, 1.2), v.z + rand.range(-1.6, 1.6), { size: s, grow: 0.6, life: 1.8, alpha: 0.5 });
    }
    if ((P.glugT -= dt) <= 0 && P.ph === 'sink' && dist(v.x, v.z, g.player.x, g.player.z) < 40) {
      P.glugT = rand.range(0.5, 1.2);
      g.audio.splash(0.18);
    }
  }

  // A stranger out of the door, swimming for the wall; Jo the same, and
  // she finds him again once he is out.
  swimOut(P, w) {
    const g = this.game, v = P.v, p = w.p, R = g.river;
    w.out = true;
    if (p.removed || p.dead) return;
    const side = rand() < 0.5 ? 1 : -1;
    let d = v.doorPoint(side);
    if (!isWater(d.x, d.z)) d = v.doorPoint(-side);
    if (!isWater(d.x, d.z)) d = { x: v.x, z: v.z };
    if (w.jo) {
      const P2 = g.partner;
      if (P2.p !== p) return;
      P2.say('joRiver', true);
      const h = new Humanoid({ ...p.outfit, avatar: p.h.avatarName ?? null });
      P2.drop();
      P2.st = 'lost'; P2.rejoinT = 0;
      this.addSwimmer(h, d, v);
      return;
    }
    const h = new Humanoid({ ...p.outfit, avatar: p.h.avatarName ?? null });
    if (v.driver === p && rand() < 0.6) { p.x = d.x; p.z = d.z; g.speech.say(p, 'plungeDriver', { force: true }); }
    // (the seated body goes; a swimmer in the same clothes takes its place)
    if (v.driver === p) v.driver = null;
    p.inVehicle = null;
    p.remove();
    this.addSwimmer(h, d, v);
  }

  addSwimmer(h, d, v) {
    const g = this.game, R = g.river;
    g.scene.add(h.root);
    R.swimmers.push({ h, x: d.x, z: d.z, heading: v.heading + Math.PI / 2, t: 0, cop: false });
    R.splash(d.x, d.z, 0.6);
  }

  // The player inside (Player.update hands him over while the car is ours).
  ride(pl, dt) {
    const g = this.game, v = pl.vehicle, P = v.plunge, input = g.input;
    pl.x = v.x; pl.z = v.z; pl.speed = 0; pl.vx = pl.vz = 0;
    pl.h.driveAim = null; pl.driveAim = null;
    if (P.ph === 'air') { g.audio.engine(true, 0.9, 0, 'car'); return; }
    g.audio.engine(false, 0, 0);
    const flooded = P.y + ROOF < WATER_Y;
    P.under = flooded ? P.under + dt : 0;
    if (P.escape) {
      // Shoulder to the door, then the window gives.
      P.escape -= dt;
      if (P.escape <= 0) {
        P.escape = 0;
        const side = pl.seatIdx === 1 ? -1 : 1;
        const d = v.doors.find((o) => o.s === side && o.glass && !o.glassGone && !o.boot && !o.hood);
        if (d) v.smashWindow(d, true);
        this.getOut(pl, v, P);
      }
      return;
    }
    if (P.under > 5) {
      pl.hurt(dt * 9);
      g.hud.help('F : forcez la vitre, vous vous noyez !');
      if (pl.health <= 6) { this.getOut(pl, v, P); pl.hurt(12); return; }
    } else g.hud.help(flooded ? 'F : forcez la vitre et remontez' : 'F : sortez de la voiture');
    if (input.take('KeyF') || (input.hit('Enter') && !g.missions.talking())) {
      if (flooded) { P.escape = 0.9; g.audio.impact('metal', v.x, v.z, 0.5); }
      else this.getOut(pl, v, P);
    }
  }

  getOut(pl, v, P) {
    const g = this.game, R = g.river;
    const deep = P.y + ROOF < WATER_Y;
    let side = pl.seatIdx === 1 ? -1 : 1;
    let d = v.doorPoint(side);
    if (!isWater(d.x, d.z)) { side = -side; d = v.doorPoint(side); }
    if (!isWater(d.x, d.z)) d = { x: v.x, z: v.z };
    if (!deep && v.openDoor) v.openDoor(side, true, 0.4);
    if (v.driver === 'player') v.driver = null;
    pl.vehicle = null; pl.seatIdx = 0;
    pl.driveAim = null; pl.h.driveAim = null; pl.h.passenger = false;
    g.scene.add(pl.h.root);
    pl.heading = v.heading + side * Math.PI / 2;
    pl.h.root.rotation.set(0, pl.heading, 0);
    pl.h.root.visible = true;
    pl.x = d.x; pl.z = d.z;
    pl.swim = true; pl.y = WATER_Y - 0.3;
    pl.vx = Math.sin(pl.heading) * 0.8; pl.vz = Math.cos(pl.heading) * 0.8;
    P.player = false;
    g.events.emit('exitVehicle', v);
    R.splash(d.x, d.z, deep ? 1 : 0.7);
    g.cam.yaw = pl.heading + Math.PI;
    // Jo, still beside him: out on her side.
    for (const w of P.who) if (w.jo && !w.out) w.at = Math.min(w.at, P.t - P.inT + 0.4);
  }

  // Off the scene: the wreck and whoever stayed in it.
  finish(P) {
    const g = this.game, v = P.v;
    if (v.removed) return;
    if (v.mission || v === g.player.vehicle) {
      // (a mission's car: kept, drowned, so the mission sees it lost)
      v.dead = true; v.health = 0; v.mesh.visible = false;
      return;
    }
    g.removeVehicle(v);
  }
}
