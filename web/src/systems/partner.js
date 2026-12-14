// Jo, the getaway partner (the phone's contact list): she comes when
// called, walks at the player's shoulder, gets in on the passenger side
// (behind him on a scooter), leans out of the window to fire on a chase,
// fights from cover on foot, goes down when hurt badly and is got back on
// her feet with E. J tells her to wait on the spot or to follow again.
// Shooting her is a bad idea: she warns twice, then goes home.
// J at the wheel of a stopped car with her beside him: they swap seats and
// she drives (to the point on the map, away from the police, or just round
// the streets) while he rides and shoots out of the window.
// Hold-ups: through a shop door with him, she takes the door inside, puts
// the customers on their knees, covers the guard and the cashier, keeps
// the witnesses off their phones and calls the police coming. Left at the
// kerb (he gets out of the car near a shop), she slides over to the wheel
// and keeps the engine running: out with the police on him, she pulls up
// to him and drives the getaway while he rides beside her.
// U swaps who is played (GTA 6's duo): the player becomes Jo, at her place,
// and Nicolito walks at her shoulder with the same brain; U again, back.

import { Ped } from './peds.js';
import { LINES } from './speech.js';
import { DUO_JOB } from './missions.js';
import { randomOutfit, PLAYER_OUTFIT } from '../entities/humanoid.js';
import { rageBrain } from './roadRage.js';
import { Driver } from './traffic.js';
import { T } from '../world/grid.js';
import { rand, dist, clamp, dampAngle, wrapAngle } from '../util.js';

export const PARTNER_FEE = 150;
const HP = 140;
const SHOT_RANGE = 34;

function partnerBrain(p, dt) {
  const P = p.game.partner;
  if (P && P.p === p) P.think(p, dt);
  else { p.anim = 'idle'; p.speed = 0; }
}

// A seat for her in what the player rides: the passenger seat of a car or
// a van, the pillion of a scooter or a motorbike (not bicycles, kick
// scooters, boards, boats, the helicopter or a bus).
function seatFor(v) {
  if (!v || v.dead || v.removed || v.isBoat || v.isHeli || !v.seats || v.seats.length < 2) return false;
  const d = v.def;
  return !(d.cycle || d.skate || d.scoot || d.bus || d.armored);
}

export class Partner {
  constructor(game) {
    this.game = game;
    this.p = null;
    this.reset();
  }

  reset() {
    if (this.p && !this.p.removed) this.drop();
    this.p = null;
    this.st = 'off'; // off, coming, with, leaving, lost
    this.order = 'follow';
    this.comeT = 0;
    this.cooldownT = 0; // (in hospital, or sulking: no answer before)
    this.ff = 0; this.ffT = 0;
    this.target = null; this.scanT = 0;
    this.path = null; this.pathT = 0; this.goal = null; this.wi = 0;
    this.clearT = 0; this.clear = false;
    this.bestD = Infinity; this.stuckT = 0;
    this.farT = 0; this.lostT = 0; this.rejoinT = 0;
    this.downT = 0; this.revT = 0;
    this.car = null; this.boardT = 0; this.leftT = 0; this.prevSp = 0;
    this.gunner = null; this.armedT = 0;
    this.chatT = 60; // (no draw from the shared random stream while she is not there)
    this.wanted = 0; this.inside = false; this.kill = null;
    this.helpOn = false;
    this.drv = null; this.swapping = false;
    this.indoor = null; this.post = null; this.heistOn = false; this.covering = null;
    this.wheelTold = false; this.shopTold = false;
    if (this.as) this.unswapNow();
    this.as = null; this.swapTold = false;
  }

  get active() { return !!this.p && !this.p.removed; }
  // The one at the shoulder (Nicolito while she is played).
  get N() { return this.as ? 'Nicolito' : 'Jo'; }
  get E() { return this.as ? 'il' : 'elle'; }
  get LA() { return this.as ? 'le' : 'la'; }

  // ---- The phone ---------------------------------------------------------
  // What she answers, and the choices offered (phone.js draws them).
  phone() {
    const g = this.game, pl = g.player;
    if (this.as) return { say: this.active ? 'Nicolito : « Je suis juste derrière toi, Jo. »' : 'Messagerie de Jo… c’est toi qui as son téléphone.', rows: [] };
    if (this.cooldownT > 0) return { say: this.downT ? 'Je suis encore aux urgences, à Édouard-Herriot. Ils me lâchent dans pas longtemps. Rappelle-moi.' : 'Tu m’as tiré dessus, Nicolito. Laisse-moi souffler un peu.', rows: [] };
    if (this.st === 'coming') return { say: 'J’arrive, j’arrive. Deux minutes.', rows: [] };
    if (this.active && this.st !== 'leaving') {
      return {
        say: rand.pick(['Je suis juste là, derrière toi.', 'Quoi ? Je suis à côté.', 'Tu m’appelles alors que je suis là ? T’es sérieux ?']),
        rows: [
          ...(g.missions.active ? [] : [{ label: 'Le coup de Noël chez Pralus', sub: 'Un braquage à deux, elle au volant', act: () => { g.missions.start(-1, DUO_JOB); } }]),
          { label: 'Rentre, Jo', sub: 'Elle rentre chez elle', act: () => this.dismiss() },
        ],
      };
    }
    if (g.interior) return { say: 'Je rentre pas là-dedans. Sors dans la rue et rappelle.', rows: [] };
    return {
      say: rand.pick(['Jo. Lulu m’a dit que t’aurais du boulot pour moi.', 'Ouais ? Si c’est pour un coup, je suis dispo.', 'Nicolito ! T’as besoin d’une chauffeuse ou d’une tireuse ?']),
      rows: [{ label: 'Viens me rejoindre', sub: `Elle prend sa part d’avance`, price: PARTNER_FEE, act: () => this.call() }],
    };
  }

  call() {
    const g = this.game;
    if (g.money < PARTNER_FEE) { g.audio.fail(); g.hud.toast('Jo : « Pas de fric, pas de Jo. »'); return false; }
    g.addMoney(-PARTNER_FEE);
    this.st = 'coming'; this.comeT = rand.range(5, 9);
    g.hud.toast('Jo : « J’arrive. Bouge pas trop. »');
    return true;
  }

  dismiss() {
    const p = this.p;
    if (!this.active) return;
    if (p.inTram && this.game.tram) this.game.tram.dropRider(p);
    if (p.inVehicle) this.getOut(p.inVehicle, true);
    this.st = 'leaving'; this.leaveT = 0;
    this.say('joBye', true);
  }

  // Gone from the street: removed (or left to the ragdoll if dead).
  drop() {
    const p = this.p;
    if (!p) return;
    if (p.inTram) { p.inTram = false; p.h.root.removeFromParent(); }
    if (p.inVehicle) { if (p.inVehicle.driver === p) p.inVehicle.driver = null; p.inVehicle = null; }
    this.drv = null;
    if (!p.dead) p.remove();
    this.p = null;
  }

  say(kind, force = false, cd = 6) {
    const g = this.game;
    // (Nicolito at her shoulder, she played: his own lines, else nothing)
    if (this.as) { kind += 'Nico'; if (!LINES[kind]) return; }
    if (this.active && g.speech) g.speech.say(this.p, kind, { cd, force });
  }

  // ---- Where she can be set down unseen ----------------------------------
  seen(x, z) {
    const g = this.game, c = g.camera.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    if (d < 5) return true;
    if (d > 150) return false;
    const fx = -Math.sin(g.cam.yaw), fz = -Math.cos(g.cam.yaw);
    if (dx * fx + dz * fz < 0.4 * d) return false;
    return g.grid.lineOfSight(c.x, c.z, x, z);
  }

  // A reachable pavement spot rMin-rMax from the player, out of the view
  // when one can be found (behind the camera first).
  spotNear(rMin, rMax, hidden = true) {
    const g = this.game, pl = g.player, grid = g.grid, yaw = g.cam.yaw;
    for (let k = 0; k < 30; k++) {
      const a = k < 18 ? yaw + rand.range(-1.4, 1.4) : rand() * Math.PI * 2, r = rand.range(rMin, rMax);
      const L = grid.landing(pl.x + Math.sin(a) * r, pl.z + Math.cos(a) * r, 8);
      if (!L || !grid.reachable(L.x, L.z) || dist(L.x, L.z, pl.x, pl.z) < rMin * 0.6) continue;
      if (hidden && this.seen(L.x, L.z)) continue;
      return L;
    }
    return hidden ? this.spotNear(rMin, rMax, false) : null;
  }

  spawn(rMin, rMax) {
    const g = this.game;
    const s = this.spotNear(rMin, rMax);
    if (!s) return false;
    if (this.as) {
      // (she is played: it is Nicolito who comes back)
      this.make(s.x, s.z, this.heroOutfit, 'Nicolito');
      this.p.heading = this.p.vh = Math.atan2(g.player.x - s.x, g.player.z - s.z);
      return true;
    }
    this.joOutfit = { ...randomOutfit(), female: true, avatar: 'Female_Adult_08', hat: null, handbag: null, shopping: null, bag: null, legs: 'pants', sleeves: 'long', build: 1 };
    this.make(s.x, s.z, this.joOutfit, 'Jo');
    this.p.heading = this.p.vh = Math.atan2(g.player.x - s.x, g.player.z - s.z);
    return true;
  }

  // Her body (or his, swapped), with the partner's brain.
  make(x, z, outfit, name) {
    const g = this.game;
    const p = new Ped(g, x, z, { persistent: true, outfit, name });
    p.speaker = name; p.ally = true; p.h.vip = true;
    p.health = HP; p.maxHealth = HP;
    p.brain = partnerBrain; p.anim = 'idle';
    p.gunSound = 'pistol'; p.h.setGun('pistol'); p.h.gun.visible = false;
    g.peds.list.push(p);
    this.p = p;
    this.path = null; this.bestD = Infinity; this.stuckT = 0;
    return p;
  }

  // ---- Taking turns: U plays the other one ---------------------------------
  // Why not now (null: go).
  swapBlock() {
    const g = this.game, pl = g.player, p = this.p;
    if (!this.active || this.st !== 'with') return this.as ? null : 'Appelez d’abord Jo (téléphone, T) pour jouer à deux.';
    if (g.missions.active && !g.missions.active.def.duo) return 'Pas pendant une mission : Lulu veut voir Nicolito.';
    if (g.interior) return 'Pas à l’intérieur.';
    if (pl.boarding || pl.alight || pl.hotwire || this.swapping) return 'Pas maintenant.';
    if (pl.tramRide || p.inTram) return 'Pas dans le tram.';
    for (const v of [pl.vehicle, p.inVehicle]) if (v && (v.def.bike || v.isBoat || v.isHeli || v.dead || v.burnTimer > 0)) return 'Pas sur ce véhicule.';
    if (pl.dead || pl.rag || pl.getup || pl.cuffed || pl.swim || pl.busy || pl.shield || pl.climb || pl.onCar) return 'Pas maintenant.';
    if (p.wounded || p.rag || p.fly || p.getup || p.dead) return this.as ? 'Nicolito est à terre.' : 'Jo est à terre.';
    if (dist(p.x, p.z, pl.x, pl.z) > 60) return 'Trop loin l’un de l’autre.';
    return null;
  }

  trySwap() {
    const g = this.game;
    const why = this.swapBlock();
    if (why) { g.hud.toast(why); return; }
    // (the partner gone while she was played: back to him where she stands)
    if (this.as && !this.active) { this.swapping = true; g.hud.fade(0.6, () => { this.swapping = false; this.unswapNow(); }); return; }
    this.swapping = true;
    g.hud.fade(0.6, () => {
      this.swapping = false;
      if (this.swapBlock()) return;
      this.swapBodies(true);
      g.hud.toast(this.as ? 'Vous jouez Jo. Nicolito vous suit (J : attendre / suivre). U : revenir à Nicolito.' : 'Retour à Nicolito.');
    });
  }

  // Bodies swapped: the player into the other one (at that one's place when
  // `move`, else each stays where it stands), the partner into the first.
  swapBodies(move) {
    const g = this.game, pl = g.player, p = this.p;
    const toJo = !this.as;
    if (toJo) this.heroOutfit = pl.outfit || PLAYER_OUTFIT;
    // Where each one is: on foot, at the wheel or beside it.
    const pv = pl.vehicle, qv = p.inVehicle;
    const A = { x: pl.x, z: pl.z, h: pl.heading, v: pv, drive: !!pv && pv.driver === 'player' };
    const B = { x: p.x, z: p.z, h: p.heading, v: qv, drive: !!qv && qv.driver === p };
    const kA = pl.health / 100, kB = p.health / (p.maxHealth || HP);
    // (out of the seats without a door: the bodies are only exchanged)
    if (pv && pv.driver === 'player') pv.driver = null;
    if (qv && qv.driver === p) qv.driver = null;
    p.inVehicle = null; this.drv = null; this.p = null;
    p.remove();
    pl.vehicle = null; pl.seatIdx = 0; pl.driveAim = null; pl.hotwire = null;
    pl.setOutfit(toJo ? this.joOutfit : this.heroOutfit, true);
    pl.h.driveAim = null;
    this.as = toJo ? 'nico' : null;
    // The player into the other one's place (move), else each stays put;
    // each character keeps its own health.
    const me = move ? B : A, at = move ? A : B;
    const q = this.make(at.x, at.z, toJo ? this.heroOutfit : this.joOutfit, toJo ? 'Nicolito' : 'Jo');
    q.health = Math.max(20, Math.round(kA * HP));
    q.heading = q.vh = at.h;
    if (at.v) {
      q.inVehicle = at.v; this.prevSp = at.v.speed;
      if (at.drive) {
        at.v.driver = q; this.seatSide = 1;
        this.drv = this.newDrv(at.v);
        // (the player on foot now: the car waits for him, engine running)
        if (me.v !== at.v) this.holdWheel(at.v, this.drv);
      } else this.seatSide = -1;
    }
    q.sync();
    pl.x = me.x; pl.z = me.z; pl.heading = me.h; pl.vx = pl.vz = 0; pl.speed = 0;
    pl.health = Math.max(20, Math.round(kB * 100));
    if (me.v) {
      pl.vehicle = me.v; pl.lastVehicle = me.v; pl.onCar = null;
      if (me.drive) { me.v.driver = 'player'; me.v.ai = null; pl.seatIdx = 0; } else pl.seatIdx = 1;
      if (!A.v && g.radio && g.radio.enter) g.radio.enter(me.v);
    } else {
      pl.h.root.position.set(pl.x, 0, pl.z); pl.h.root.rotation.set(0, pl.heading, 0);
      if (A.v && g.radio && g.radio.exit) g.radio.exit();
    }
    g.cam.yaw = (me.v ? me.v.heading : pl.heading) + Math.PI;
    this.order = 'follow'; this.hold = null; this.target = null; this.armedT = 0;
    this.farT = 0; this.helloT = -1; this.car = null; this.boardT = 0;
  }


  // Back to Nicolito at once (a mission starts, a respawn, a new game):
  // each stays where it stands.
  unswapNow() {
    const g = this.game, pl = g.player;
    if (!this.as) return;
    const bike = (v) => v && (v.def.bike || v.isBoat || v.isHeli);
    if (this.active && !this.p.wounded && !bike(this.p.inVehicle) && !bike(pl.vehicle)) { this.swapBodies(false); return; }
    if (this.active) { this.drop(); this.st = 'off'; } // (rather than a Jo in his clothes)
    this.as = null;
    pl.setOutfit(this.heroOutfit, true);
  }

  // Set her down near the player out of sight (lost behind, back out of a
  // building), at once.
  catchUp(rMin = 6, rMax = 12) {
    const p = this.p, s = this.spotNear(rMin, rMax);
    if (!p || !s) return false;
    if (p.rag) { p.rag.dispose(); p.rag = null; }
    p.getup = null; p.fly = null;
    p.x = s.x; p.z = s.z; p.y = 0;
    p.heading = p.vh = Math.atan2(this.game.player.x - p.x, this.game.player.z - p.z);
    p.sync();
    this.path = null; this.bestD = Infinity; this.stuckT = 0; this.farT = 0;
    return true;
  }

  // ---- Hits, down, friendly fire (Ped.damage) ----------------------------
  hurt(p, amount, from) {
    const g = this.game;
    this.hurtT = g.time;
    if (from === 'player' && amount > 0 && this.st === 'with') {
      if (g.time - this.ffT > 60) this.ff = 0;
      this.ff++; this.ffT = g.time;
      if (this.ff >= 3 && p.health > 0) {
        this.say('joQuit', true);
        this.cooldownT = 240; this.downT = 0;
        this.st = 'leaving'; this.leaveT = 0;
        return;
      }
      this.say('joFF', true, 2);
    } else if (amount >= 8 && p.health > 0) this.say('joHit', false, 5);
  }

  // Health at zero: on the ground, bleeding, alive until got up or taken
  // away by the SAMU (true: Ped.damage does not kill her).
  down(p) {
    const g = this.game;
    if (this.st === 'off') return false;
    p.health = 1;
    if (p.wounded) return true;
    if (p.inTram && g.tram) g.tram.dropRider(p);
    if (p.inVehicle) { const v = p.inVehicle; this.getOut(v, true); }
    p.wounded = true; p.bleedT = 1e9; p.moanT = rand.range(0.8, 2);
    p.h.gun.visible = false; p.anim = 'idle';
    if (!p.fly) this.fall(p, p.lastHit);
    this.downT = 0; this.revT = 0; this.kickAt = 0;
    this.say('joDown', true);
    g.hud.toast(`${this.N} est à terre : maintenez E près ${this.as ? 'de lui' : 'd’elle'} pour ${this.LA} relever.`);
    return true;
  }

  // Down she goes (the way the shot pushed her, else any way), and again
  // if something (a car, a wall) holds her up.
  fall(p, d) {
    const a = d && (d.x || d.z) ? Math.atan2(d.x, d.z) : rand() * Math.PI * 2;
    p.fly = { vx: Math.sin(a) * 2.2, vz: Math.cos(a) * 2.2, vy: 0.35, spin: 2.2 };
  }

  // Cops aim at her now and then when she is near the fight (police.js).
  drawFire(c, dPlayer) {
    const p = this.p;
    if (!this.active || p.inVehicle || p.wounded || p.dead || this.st !== 'with') return null;
    const d = dist(c.x, c.z, p.x, p.z);
    if (d > 36 || d > dPlayer + 8 || rand() > (d < dPlayer ? 0.35 : 0.2)) return null;
    return this.game.grid.lineOfSight(c.x, c.z, p.x, p.z) ? p : null;
  }

  // ---- Who she fires at --------------------------------------------------
  hostiles(x, z, range) {
    const g = this.game, pol = g.police, pl = g.player, grid = g.grid;
    const copsOn = pol.wanted >= 2 || (pol.wanted >= 1 && g.time - (g.weapons.lastShotT || -99) < 4);
    let best = null, bd = range;
    const take = (o, x2, z2, car) => {
      const d = dist(x, z, x2, z2);
      if (d >= bd || !grid.lineOfSight(x, z, x2, z2)) return;
      bd = d; best = { o, car, x: x2, z: z2, d };
    };
    if (copsOn) {
      for (const c of pol.cops) if (!c.dead && !c.removed && !c.inVehicle && !c.wounded && !(c.downed && !c.downed.gun)) take(c, c.x, c.z, false);
      for (const v of pol.units) if (!v.dead && !v.removed && v.ai) take(v, v.x, v.z, true);
    }
    for (const q of g.peds.list) {
      if (q === this.p || q.dead || q.removed || q.cop || q.ally || q.wounded || (q.downed && !q.downed.gun)) continue;
      if (Math.abs(q.x - x) > range || Math.abs(q.z - z) > range) continue;
      // (mission gunmen once alerted, a man storming the player, an armed guard after him)
      const armed = q.brain && q.alerted && q.h.gun.visible;
      const rage = q.brain === rageBrain && dist(q.x, q.z, pl.x, pl.z) < 8;
      if (armed || rage) take(q, q.x, q.z, false);
    }
    // (a henchmen car firing from its window)
    for (const v of g.vehicles) {
      if (!v.gunner || !v.mission || v.dead || v.removed || !v.driver || v.driver === 'player' || v.driver.dead) continue;
      if (Math.abs(v.x - x) > range || Math.abs(v.z - z) > range) continue;
      take(v, v.x, v.z, true);
    }
    return best;
  }

  fireAt(shooter, T, acc) {
    const g = this.game, o = T.o;
    const tgt = T.car ? { x: o.x, z: o.z, y: (o.y || 0) + 0.05 } : o;
    g.weapons.npcShoot(shooter, tgt, acc);
    // (her gunfire is heard: the street panics, a cop in sight keeps the heat on)
    g.police.crime(1, shooter.x, shooter.z, 'shot');
    if (!T.car && o.dead && !this.kill) this.kill = o;
  }

  // ---- On foot -----------------------------------------------------------
  // Toward (tx, tz) at `speed`: straight when the way is clear, along an
  // A* path round the blocks when not.
  goTo(p, tx, tz, speed, dt, anim) {
    const g = this.game, grid = g.grid;
    if ((this.clearT -= dt) <= 0) { this.clearT = 0.3; this.clear = grid.clearPath(p.x, p.z, tx, tz, 0.3); }
    let gx = tx, gz = tz;
    if (!this.clear) {
      this.pathT -= dt;
      if (!this.path || this.pathT <= 0 || dist(this.goal.x, this.goal.z, tx, tz) > 4) {
        this.path = grid.findPath(p.x, p.z, tx, tz, 6000, 0.5);
        this.goal = { x: tx, z: tz }; this.pathT = 2; this.wi = 1;
      }
      const P = this.path;
      if (P && P.length > 1) {
        while (this.wi < P.length - 1 && dist(p.x, p.z, P[this.wi].x, P[this.wi].z) < 1.3) this.wi++;
        gx = P[Math.min(this.wi, P.length - 1)].x; gz = P[Math.min(this.wi, P.length - 1)].z;
      }
    } else this.path = null;
    const face = Math.atan2(gx - p.x, gz - p.z);
    p.speed = speed; p.anim = anim || (speed > 4 ? 'run' : 'walk');
    p.heading = dampAngle(p.heading, p.steerFree(face, true, 1.6), 9, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    // (no closer for a while: round again, or set down out of sight)
    const d = dist(p.x, p.z, tx, tz);
    if (d < this.bestD - 0.3) { this.bestD = d; this.stuckT = 0; } else this.stuckT += dt;
    if (this.stuckT > 2.5 && this.path) this.pathT = 0;
    if (this.stuckT > 5 && (!this.seen(p.x, p.z) || this.stuckT > 12)) this.catchUp(3, 7);
  }

  think(p, dt) {
    const g = this.game, pl = g.player;
    p.anim = 'idle'; p.speed = 0;
    if (this.st === 'off') return;
    if (g.interior) { if (this.indoor === g.interior && !p.wounded) this.thinkInside(p, dt); return; }
    if (this.st === 'leaving') {
      // Off down the street, away from him; gone once out of sight.
      this.leaveT += dt;
      const ax = p.x - pl.x, az = p.z - pl.z, l = Math.hypot(ax, az) || 1;
      p.h.gun.visible = false;
      this.goTo(p, p.x + ax / l * 20, p.z + az / l * 20, 1.6, dt, 'walk');
      if ((l > 25 && !this.seen(p.x, p.z)) || this.leaveT > 40) { this.drop(); this.st = 'off'; }
      return;
    }
    const dP = dist(p.x, p.z, pl.x, pl.z);
    // Him in cuffs: she floors the officer walking him off, or picks the
    // lock once they are clear (systems/arrest.js).
    if ((pl.cuffed || pl.cuffs) && g.arrest && g.arrest.joUpdate(this, p, dt)) return;
    // A car to get into: his (or the one he is getting into).
    const car = pl.vehicle ? (pl.vehicle.driver === 'player' ? pl.vehicle : null) : (pl.boarding && pl.boarding.v) || null;
    const holdFar = this.order === 'hold' && this.hold && car && dist(this.hold.x, this.hold.z, car.x, car.z) > 30;
    if (car && seatFor(car) && !pl.dead && !holdFar) { this.order = 'follow'; this.hold = null; this.boardCar(p, car, dt, dP); return; }
    this.car = null;
    // Gunfire about: the pistol out, at whoever threatens them.
    if ((this.scanT -= dt) <= 0) { this.scanT = 0.3; this.target = this.hostiles(p.x, p.z, SHOT_RANGE); }
    const T = this.target && !(this.target.o.dead || this.target.o.removed) ? this.target : null;
    const hold = this.order === 'hold' && this.hold;
    if (T) {
      this.fight(p, T, dt, dP, hold);
      return;
    }
    if ((this.armedT -= dt) <= 0 && p.h.gun.visible) p.h.gun.visible = false;
    p.crouch = false; p.cover = null;
    if (hold) {
      // Waiting where she was told.
      if (dist(p.x, p.z, this.hold.x, this.hold.z) > 1.2) this.goTo(p, this.hold.x, this.hold.z, 2.4, dt, 'walk');
      else { this.bestD = Infinity; p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 3, dt); }
      return;
    }
    // The shooting over: the bodies nearby gone through (loot.js).
    if (g.loot && !p.wounded && g.loot.joUpdate(this, p, dt, dP)) return;
    // At his shoulder: a step behind and to the side.
    const s = this.slot(), dS = dist(p.x, p.z, s.x, s.z);
    if (dS > 0.7 && (dP > 1.6 || dS > 2.2)) {
      const sp = dP > 9 ? (pl.speed > 5 ? 6.8 : 5.8) : dS > 3 ? Math.max(3.4, pl.speed + 0.9) : clamp(Math.min(pl.speed + 0.5, dS * 1.8), 1.2, 6.5);
      this.goTo(p, s.x, s.z, sp, dt);
    } else {
      this.bestD = Infinity; this.stuckT = 0;
      p.heading = dampAngle(p.heading, pl.speed > 0.5 ? pl.heading : Math.atan2(pl.x - p.x, pl.z - p.z) + 0.6, 4, dt);
      if ((this.chatT -= dt) <= 0) { this.chatT = rand.range(50, 110); if (!g.police.wanted && dP < 4) this.say('joChat', false, 30); }
    }
  }

  // He sits at the wheel of a stopped car with a seat for her.
  waitingCar() {
    const v = this.game.player.vehicle;
    return !!v && v.driver === 'player' && v.speed < 1 && seatFor(v);
  }

  slot() {
    const g = this.game, pl = g.player, h = pl.heading;
    const fx = Math.sin(h), fz = Math.cos(h), lx = Math.cos(h), lz = -Math.sin(h);
    const back = pl.speed > 4 ? 2.2 : 1.3;
    for (const side of [1, -1, 0]) {
      const x = pl.x - fx * back + lx * 1.0 * side, z = pl.z - fz * back + lz * 1.0 * side;
      if (!g.grid.blocked(x, z)) return { x, z };
    }
    return { x: pl.x - fx * back, z: pl.z - fz * back };
  }

  fight(p, T, dt, dP, hold) {
    const g = this.game, pl = g.player;
    if (!p.h.gun.visible) { p.h.setGun('pistol'); p.h.gun.visible = true; this.say('joCombat', true, 4); }
    this.armedT = 6;
    const tx = T.o.x, tz = T.o.z, d = dist(p.x, p.z, tx, tz);
    const face = Math.atan2(tx - p.x, tz - p.z);
    let moving = false;
    // (never far from him: back toward him, gun up)
    const anchor = hold ? this.hold : pl;
    if (dist(p.x, p.z, anchor.x, anchor.z) > (hold ? 6 : 13)) {
      p.cover = null; p.crouch = false;
      const s = hold ? this.hold : this.slot();
      this.goTo(p, s.x, s.z, 4.4, dt, 'aim');
      moving = true;
    } else if (d > 7 && !pl.vehicle) {
      const cs = g.cover.aiUpdate(p, dt, tx, tz);
      if (cs === 'move' || cs === 'duck') { p.shootCd = Math.max(p.shootCd, 0.25); return; }
    } else { p.cover = null; p.crouch = false; }
    if (!moving) { p.anim = 'aim'; p.heading = dampAngle(p.heading, face, 10, dt); }
    if (p.suppT > 0.8 && !p.cover && !moving) { p.anim = 'cover'; p.shootCd = Math.max(p.shootCd, 0.3); return; }
    p.shootCd -= dt;
    if (p.shootCd <= 0 && d < SHOT_RANGE) {
      p.shootCd = rand.range(0.45, 1.05);
      if (!moving) p.heading = face;
      this.fireAt(p, T, 0.34 * clamp(1.35 - d / 40, 0.35, 1.1) * (moving ? 0.55 : 1));
    }
  }

  // ---- Cars ----------------------------------------------------------------
  // To the passenger door (round the car), the door opened, in.
  boardCar(p, v, dt, dP) {
    const g = this.game;
    if (this.car !== v) { this.car = v; this.boardT = 0; this.leftT = 0; this.path = null; this.bestD = Infinity; }
    p.h.gun.visible = false; p.cover = null; p.crouch = false;
    const bike = !!v.def.bike;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const s = v.seats[1], off = bike ? 0.75 : v.halfW + 0.45;
    let side = -1;
    let tx = v.x + rx * off * side + fx * s.z, tz = v.z + rz * off * side + fz * s.z;
    if (g.grid.blocked(tx, tz)) { side = 1; tx = v.x + rx * off + fx * s.z; tz = v.z + rz * off + fz * s.z; }
    const d = dist(p.x, p.z, tx, tz);
    // He drives off without her.
    if (v.speed > 4 && d > 2.5) {
      this.leftT += dt;
      if (this.leftT > 0.6 && !this.leftSaid) { this.leftSaid = true; this.say('joWait', true); }
      if (dP > 45) { p.speed = 0; p.anim = 'idle'; p.heading = dampAngle(p.heading, Math.atan2(v.x - p.x, v.z - p.z), 4, dt); return; }
    } else this.leftSaid = false;
    if (this.boardT > 0) {
      // At the door: it swings, she gets in.
      this.boardT += dt;
      p.speed = 0; p.anim = 'idle';
      p.heading = dampAngle(p.heading, Math.atan2(-rx * side, -rz * side), 12, dt);
      if (v.speed > 2.5) { this.boardT = 0; return; }
      if (this.boardT > 0.45) this.getIn(v, side);
      return;
    }
    if (d < 0.6 || (d < 1.4 && this.stuckT > 0.6)) {
      if (v.speed > 2.5) { p.speed = 0; return; }
      this.boardT = 0.001;
      if (!bike && v.openDoor) { v.openDoor(side, true, 5); g.audio.door && g.audio.door(); }
      return;
    }
    // (round the car's end rather than through it)
    const lat = (p.x - v.x) * rx + (p.z - v.z) * rz, along = (p.x - v.x) * fx + (p.z - v.z) * fz;
    let gx = tx, gz = tz;
    if (!bike && lat * side < 0 && Math.abs(lat) > v.halfW * 0.4 && Math.abs(along) < v.halfL + 0.5 && d < 8) {
      const end = (along >= 0 ? 1 : -1) * (v.halfL + 0.8);
      gx = v.x + rx * Math.sign(lat) * off + fx * end; gz = v.z + rz * Math.sign(lat) * off + fz * end;
    }
    const sp = d > 6 ? 5.6 : d > 2 ? 4 : 2.4;
    this.goTo(p, gx, gz, sp, dt);
  }

  getIn(v, side) {
    const g = this.game, p = this.p;
    this.boardT = 0;
    p.inVehicle = v; p.speed = 0; p.vs = 0;
    p.cover = null; p.crouch = false;
    p.h.gun.visible = false;
    this.seatSide = side;
    if (!v.def.bike && v.openDoor) v.openDoor(side, true, 0.15);
    this.prevSp = v.speed;
    this.say(v.def.bike ? 'joPillion' : 'joIn', false, 20);
  }

  // Out by her door (a bail at speed: thrown out and rolling).
  getOut(v, force = false) {
    const g = this.game, p = this.p;
    if (!p || p.inVehicle !== v) return;
    p.inVehicle = null;
    // (at the wheel: the car is left to him, or to roll on)
    if (v.driver === p) { v.driver = null; this.drv = null; this.seatSide = 1; }
    p.h.driveAim = null; p.h.passenger = false;
    if (p.h.helmetOn && p.h.setHelmet) p.h.setHelmet(false);
    const bail = !force && !v.def.bike && v.speed > 4;
    let pt = null;
    for (const side of [this.seatSide || -1, -(this.seatSide || -1)]) {
      const q = v.doorPoint(side);
      if (!g.grid.blocked(q.x, q.z)) { pt = q; if (!v.def.bike && v.openDoor && !v.dead) bail ? v.flingDoor(side, true, 4) : v.openDoor(side, true, 0.7); break; }
    }
    if (!pt) pt = g.grid.landing(v.x, v.z, 10) || { x: v.x, z: v.z };
    p.x = pt.x; p.z = pt.z; p.y = 0;
    p.heading = p.vh = v.heading;
    g.scene.add(p.h.root);
    p.h.root.rotation.set(0, p.heading, 0);
    p.sync();
    this.path = null; this.bestD = Infinity; this.stuckT = 0;
    if (bail || v.dead || v.burnTimer > 0) {
      const k = bail ? 0.8 : 0.3, ax = p.x - v.x, az = p.z - v.z, l = Math.hypot(ax, az) || 1;
      p.fly = { vx: v.vx * k + ax / l * 1.8, vz: v.vz * k + az / l * 1.8, vy: 0.6, spin: 2 + v.speed * 0.1 };
      if (bail && v.speed > 9) p.damage((v.speed - 9) * 1.5, null, 'fall');
    }
  }

  // Riding with him: seated, the gun out of the window at a chase.
  ride(p, v, dt) {
    const g = this.game, pl = g.player;
    // (the player got out, swapped car, or it burns: out she gets)
    if (pl.vehicle !== v && !pl.vehicle && !v.removed && !v.dead && !(v.burnTimer > 0) && !pl.dead && (this.shopNear(v) || (this.keepWheel && !v.def.bike))) { this.takeWheel(v); return; }
    if (pl.vehicle !== v || v.removed || v.dead || v.burnTimer > 0 || pl.dead) {
      if (v.burnTimer > 0 || v.dead) this.say('joBurn', true);
      this.getOut(v, false);
      return;
    }
    p.h.passenger = !v.def.bike;
    // Hard knocks: a word about his driving.
    const drop = this.prevSp - v.speed;
    this.prevSp = v.speed;
    if (drop > 8) this.say('joCrash', false, 8);
    if ((this.scanT -= dt) <= 0) { this.scanT = 0.3; this.target = g.police.wanted || g.missions.active ? this.hostiles(v.x, v.z, 32) : null; }
    const T = this.target && !(this.target.o.dead || this.target.o.removed) ? this.target : null;
    let aim = null;
    if (T) {
      const a = wrapAngle(Math.atan2(T.x - v.x, T.z - v.z) - v.heading);
      // (not through the windscreen, nor back across his face)
      const passSide = (this.seatSide || -1) < 0;
      const ok = v.def.bike ? Math.abs(a) > 0.5 : Math.abs(a) > 0.55 && (passSide ? a < 0.4 || Math.abs(a) > 2.4 : a > -0.4 || Math.abs(a) > 2.4);
      if (ok) aim = a;
    }
    p.h.driveAim = aim;
    p.h.gun.visible = aim !== null;
    if (aim === null) {
      if ((this.chatT -= dt) <= 0) { this.chatT = rand.range(45, 100); if (!g.police.wanted && v.speed > 4) this.say('joChat', false, 30); }
      return;
    }
    this.armedT = 4;
    const gn = this.gunner || (this.gunner = { x: 0, z: 0, y: 1.3, ally: true, gunSound: 'pistol', shootCd: 0.6, h: null });
    const a = v.heading + aim, r = v.halfW + 0.35;
    gn.x = v.x + Math.sin(a) * r; gn.z = v.z + Math.cos(a) * r; gn.y = (v.y || 0) + (v.def.bike ? 1.4 : 1.25);
    gn.inVehicle = v; gn.suppT = p.suppT;
    gn.shootCd -= dt;
    if (gn.shootCd <= 0) {
      gn.shootCd = rand.range(0.35, 0.8);
      const jolt = Math.min(1, v.speed / 25);
      this.fireAt(gn, T, 0.28 * (1 - 0.45 * jolt) * clamp(1.3 - T.d / 40, 0.3, 1));
      if (rand() < 0.15) this.say('joDriveBy', false, 6);
    }
  }

  // ---- At the wheel --------------------------------------------------------
  // Seats swapped behind a short fade: she at the wheel (toHer) or him.
  swap(toHer) {
    const g = this.game, pl = g.player, p = this.p, v = pl.vehicle;
    this.swapping = true;
    if (g.audio.door) g.audio.door();
    g.hud.fade(0.7, () => {
      this.swapping = false;
      if (!this.active || p.inVehicle !== v || !v || pl.vehicle !== v || v.removed || v.dead || p.wounded) return;
      p.h.driveAim = null; p.h.gun.visible = false;
      if (toHer) {
        if (v.driver !== 'player') return;
        v.driver = p; this.seatSide = 1;
        this.drv = this.newDrv(v);
        pl.seatIdx = 1; pl.driveAim = null;
        this.say('joDrive', true);
        if (!this.driveTold) { this.driveTold = true; g.hud.toast('Jo conduit. Un point sur la carte (M) : elle vous y emmène. Clic droit : tirer par la fenêtre. J : reprendre le volant. F : descendre.'); }
      } else {
        if (v.driver !== p) return;
        v.driver = 'player'; this.seatSide = -1; this.drv = null;
        pl.seatIdx = 0; pl.driveAim = null;
        this.say('joWheel', true);
      }
    });
  }

  // F at speed in the passenger seat: she pulls up (false: not her car).
  pullOver(v) {
    const D = this.drv;
    if (!D || D.v !== v || !this.active) return false;
    if (!D.stop) { D.stop = 'out'; this.say('joPull', true); }
    return true;
  }

  // The nearest police car or officer behind them, to drive away from.
  chaser(v) {
    const g = this.game;
    let best = null, bd = 140;
    for (const u of g.police.units) {
      if (u.dead || u.removed || !u.driver) continue;
      const d = dist(u.x, u.z, v.x, v.z);
      if (d < bd) { bd = d; best = u; }
    }
    if (!best) for (const c of g.police.cops) {
      if (c.dead || c.removed || c.inVehicle) continue;
      const d = dist(c.x, c.z, v.x, v.z);
      if (d < bd * 0.6) { bd = d / 0.6; best = c; }
    }
    return best;
  }

  // The navigation grid's costs for a car: roads cheap, the rest (squares,
  // quays, pavements) a last resort. Built once, the first time she drives.
  carRoute(x0, z0, x1, z1) {
    const G = this.game.grid;
    if (!G.navCost) return null;
    let C = Partner.carCost;
    if (!C || C.length !== G.navCost.length) {
      C = Partner.carCost = new Float32Array(G.navCost.length);
      const S = G.navS, nw = G.nw, nh = G.nh, cells = G.cells, w = G.w;
      for (let z = 0; z < nh; z++) for (let x = 0; x < nw; x++) {
        const i = z * nw + x, c = G.navCost[i];
        if (c < 0) { C[i] = -1; continue; }
        let road = 0;
        for (let oz = 0; oz < S; oz++) for (let ox = 0; ox < S; ox++) if (cells[(z * S + oz) * w + x * S + ox] === T.ROAD) road++;
        C[i] = road >= 2 ? 1 : 14;
      }
    }
    const keep = G.navCost;
    G.navCost = C;
    try { return G.findPath(x0, z0, x1, z1, 40000, 1.3); } finally { G.navCost = keep; }
  }

  // A point L metres on along the route from where the car is.
  static ahead(R, x, z, L) {
    let bi = 0, bt = 0, bd = Infinity;
    for (let i = 0; i < R.length - 1; i++) {
      const a = R[i], b = R[i + 1], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
      const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / l2, 0, 1);
      const d = Math.hypot(a.x + ex * t - x, a.z + ez * t - z);
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
    if (R.length < 2) return R[0];
    let i = bi, t = bt, left = L;
    while (i < R.length - 1) {
      const a = R[i], b = R[i + 1], sl = Math.hypot(b.x - a.x, b.z - a.z), rest = sl * (1 - t);
      if (rest >= left) { const k = t + left / (sl || 1); return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }; }
      left -= rest; i++; t = 0;
    }
    return R[R.length - 1];
  }

  // Driving: to the map's point by the streets (the GPS route), away from
  // the police when wanted (red lights run, faster), else round the town
  // keeping to the rules. Pulled up: at the point, when asked, or before
  // he takes the wheel back.
  drive(p, v, dt) {
    const g = this.game, pl = g.player, D = this.drv, ai = D.ai;
    p.h.driveAim = null; p.h.gun.visible = false; p.h.passenger = false;
    if (v.removed || v.dead || v.burnTimer > 0 || (v.upY !== undefined && v.upY < 0.4)) {
      if (v.burnTimer > 0 || v.dead) this.say('joBurn', true);
      this.getOut(v, false);
      return;
    }
    if (D.wait) { this.waitAtWheel(p, v, D, dt); return; }
    // (stopped at the point, he gets out: she keeps the engine running;
    // or he got out by a shop: the getaway car waits)
    if (!D.stop && pl.vehicle !== v && !pl.vehicle && !pl.dead && v.speed < 2 && (D.parked || this.shopNear(v))) { this.holdWheel(v, D); this.say('joWheelWait', false, 20); return; }
    if ((pl.vehicle !== v || pl.dead) && D.stop !== 'out') D.stop = 'out';
    // J: pull up and swap back.
    if (g.input.hit('KeyJ') && pl.vehicle === v && !pl.dead && !g.phone.open && !this.swapping && !D.stop) { D.stop = 'swap'; this.say('joPull', true); }
    const wp = g.hud.waypoint, w = g.police.wanted;
    // At the point (or just past it: off the road, it is never reached).
    const dW = wp ? dist(v.x, v.z, wp.x, wp.z) : Infinity;
    if (!wp) D.minD = Infinity;
    else if (!D.stop && !D.parked && (dW < 18 || (dW < 45 && dW > D.minD + 4))) D.stop = 'there';
    D.minD = Math.min(D.minD, dW);
    if (D.stop || D.parked) {
      const fv = v.forwardSpeed;
      v.physics(dt, { throttle: fv > 0.5 ? -1 : fv < -0.5 ? 1 : 0, steer: 0, handbrake: v.speed < 1.2 }, g.grid);
      v.brakeLight = 1;
      if (D.parked) {
        // At the point: engine running, until a new point, the police, or J.
        v.blink = 2;
        if (w > 0 || (wp && dW > 30)) { D.parked = false; v.blink = 0; D.minD = Infinity; }
        if (g.input.hit('KeyJ') && pl.vehicle === v && !this.swapping) this.swap(false);
        return;
      }
      if (v.speed < 0.9) {
        const why = D.stop;
        D.stop = null;
        if (why === 'out') {
          // (pulled up for him: he gets out, then she does)
          if (pl.vehicle === v && !pl.dead) pl.exitVehicle();
          this.getOut(v, false);
          return;
        }
        if (why === 'swap') { this.swap(false); D.parked = true; return; }
        if (why === 'there') {
          this.say('joThere', true);
          g.hud.waypoint = null; g.hud.wpRoute = null;
          D.parked = true;
        }
      }
      return;
    }
    ai.rush = w > 0;
    ai.cruise = w > 0 ? 16 : wp ? 13 : 11;
    let toward = null;
    if (wp) {
      // (her own route by the roads, again every 2 s)
      if ((D.routeT = (D.routeT || 0) - dt) <= 0 || D.routeTo !== wp) { D.routeT = 2; D.routeTo = wp; D.route = this.carRoute(v.x, v.z, wp.x, wp.z); }
      const R = D.route || g.hud.wpRoute;
      const q = R && R.length > 1 ? Partner.ahead(R, v.x, v.z, 16) : wp;
      toward = Math.atan2(q.x - v.x, q.z - v.z);
    } else if (w > 0) {
      if ((D.copT -= dt) <= 0) { D.copT = 0.5; D.cop = this.chaser(v); }
      if (D.cop && !D.cop.removed) toward = Math.atan2(v.x - D.cop.x, v.z - D.cop.z);
    }
    ai.toward = toward;
    ai.mode = 'cruise';
    ai.drive(dt, g);
    // Wedged (a post, a kerb, a jam that does not move): she gives up the wheel.
    D.stuckT += dt;
    if (dist(v.x, v.z, D.ax, D.az) > 4 || ai.redT > 0) { D.ax = v.x; D.az = v.z; D.stuckT = 0; }
    else if (D.stuckT > 12) { D.stuckT = 0; D.stop = 'swap'; this.say('joStuck', true); }
    // A word now and then: the chase, the drive.
    if ((D.chatT -= dt) <= 0) {
      D.chatT = rand.range(25, 60);
      if (w > 0) this.say('joChase', false, 12);
      else if (v.speed > 5) this.say('joDriving', false, 30);
    }
  }

  // ---- The getaway driver ----------------------------------------------------
  newDrv(v) {
    const ai = new Driver(v, { cruise: 11 });
    ai.turnBias = 0; ai.biasT = 1e9;
    return { v, ai, stop: null, parked: false, wait: false, pick: null, chatT: 20, copT: 0, cop: null, minD: Infinity, ax: v.x, az: v.z, stuckT: 0 };
  }

  // A shop with a till within reach of the car: a job about to be done.
  shopNear(v) {
    const g = this.game, d = v.def;
    if (d.bike || d.bus || v.isBoat || v.isHeli || v.speed > 2 || !g.interiors) return null;
    let best = null, bd = 35;
    for (const s of g.interiors.shops) {
      if (s.def.home || !s.B.tills.length) continue;
      const k = dist(s.door.x, s.door.z, v.x, v.z);
      if (k < bd) { bd = k; best = s; }
    }
    return best;
  }

  // He got out by a shop: she slides across to the wheel, engine running.
  takeWheel(v) {
    const g = this.game, p = this.p;
    p.h.driveAim = null; p.h.gun.visible = false; p.h.passenger = false;
    v.driver = p; this.seatSide = 1;
    this.drv = this.newDrv(v);
    this.holdWheel(v, this.drv);
    this.say('joWheelWait', true);
    if (!this.wheelTold) { this.wheelTold = true; g.hud.toast(`${this.N} passe au volant et laisse tourner le moteur. F près de la voiture : monter côté passager pour la fuite · J : ${this.E} descend vous suivre.`); }
  }

  // Waiting at the wheel for him (parked, hazards off, engine on).
  holdWheel(v, D) {
    D.wait = true; D.parked = false; D.stop = null; D.pick = null; D.minD = Infinity;
    D.waitT = 0; D.farT = 0;
    v.blink = 0;
  }

  waitAtWheel(p, v, D, dt) {
    const g = this.game, pl = g.player, ai = D.ai;
    D.waitT += dt;
    // He is in beside her: off they go (from the police, to the map's point).
    if (pl.vehicle === v && !pl.dead) {
      D.wait = false; D.pick = null; D.minD = Infinity;
      this.say(g.police.wanted ? 'joGetaway' : 'joDrive', true);
      return;
    }
    const dP = dist(v.x, v.z, pl.x, pl.z), w = g.police.wanted;
    // J on foot near the car: out she gets, and with him.
    if (g.input.hit('KeyJ') && !pl.vehicle && !pl.dead && !g.phone.open && dP < 30) {
      D.wait = false;
      this.getOut(v, true);
      this.order = 'follow'; this.hold = null;
      this.say('joFollow', true);
      pl.gest = 'hail'; pl.gestT = 0.8;
      return;
    }
    // Gone off without her for good: she leaves the car and catches up.
    D.farT = !pl.vehicle && dP > 120 ? D.farT + dt : 0;
    if (D.farT > 8 || (pl.vehicle && pl.vehicle !== v && dP > 40)) {
      D.wait = false;
      this.getOut(v, true);
      this.order = 'follow'; this.hold = null;
      return;
    }
    // The police after him, he is on foot not far: she comes to get him.
    if (!D.pick && w > 0 && !pl.vehicle && !pl.dead && !pl.swim && dP > 13 && dP < 110) {
      D.pick = { t: 0, minD: Infinity, routeT: 0, route: null };
      this.say('joPickup', true);
    }
    const Pk = D.pick;
    if (Pk) {
      Pk.t += dt;
      const done = pl.vehicle || pl.dead || dP < 9 || (dP < 45 && dP > Pk.minD + 5) || Pk.t > 45 || (w === 0 && Pk.t > 15);
      Pk.minD = Math.min(Pk.minD, dP);
      if (!done) {
        if ((Pk.routeT -= dt) <= 0) { Pk.routeT = 1.5; Pk.route = this.carRoute(v.x, v.z, pl.x, pl.z); }
        const q = Pk.route && Pk.route.length > 1 ? Partner.ahead(Pk.route, v.x, v.z, 12) : pl;
        ai.toward = Math.atan2(q.x - v.x, q.z - v.z);
        ai.rush = true; ai.cruise = dP < 30 ? 7 : 13; ai.mode = 'cruise';
        ai.drive(dt, g);
        // (wedged: she stops where she is and honks)
        D.stuckT += dt;
        if (dist(v.x, v.z, D.ax, D.az) > 3 || ai.redT > 0) { D.ax = v.x; D.az = v.z; D.stuckT = 0; }
        else if (D.stuckT > 6) { D.stuckT = 0; Pk.t = 99; }
        return;
      }
      D.pick = null;
      if (!pl.vehicle && !pl.dead) { this.say('joGetIn', true); if (g.audio.horn) g.audio.horn(v.x, v.z); }
    }
    // Stood at the kerb: brakes on, engine running.
    const fv = v.forwardSpeed;
    v.physics(dt, { throttle: fv > 0.5 ? -1 : fv < -0.5 ? 1 : 0, steer: 0, handbrake: v.speed < 1.2 }, g.grid);
    v.brakeLight = v.speed > 0.5 ? 1 : 0;
    // (out of a shop with the police on him, near: a honk and a shout)
    if (w > 0 && !pl.vehicle && dP < 30 && (D.honkT = (D.honkT || 0) - dt) <= 0) {
      D.honkT = rand.range(3.5, 6);
      if (g.audio.horn) g.audio.horn(v.x, v.z);
      this.say('joGetIn', false, 5);
    } else if (w === 0 && D.waitT > 60 && (D.chatT -= dt) <= 0) { D.chatT = rand.range(40, 80); this.say('joWaiting', false, 30); }
  }

  // ---- Inside a shop with him ----------------------------------------------
  // Through the door together (interiors.enter): she takes the door, inside.
  enterShop(shop) {
    const g = this.game, p = this.p, B = shop.B;
    this.indoor = null;
    if (!this.active || this.st !== 'with' || this.order !== 'follow' || p.inVehicle || p.wounded || p.rag || p.fly || p.dead) return;
    if (shop.def.home || !B.tills.length || dist(p.x, p.z, shop.door.x, shop.door.z) > 14) return;
    let post = null;
    for (const sx of [1.4, -1.4, 1, -1, 2, -2]) {
      const x = B.ox + sx, z = B.oz + 1.4;
      if (!B.grid.blocked(x, z) && !B.grid.blocked(x, z + 0.5)) { post = { x, z }; break; }
    }
    if (!post) return;
    this.indoor = shop; this.post = post;
    this.clubSaid = false; this.danceSaid = false;
    this.heistOn = false; this.covering = null; this.coverT = 0; this.warnWave = -1; this.roomT = 0;
    if (p.getup) p.getup = null;
    p.x = post.x; p.z = post.z; p.y = 0;
    p.heading = p.vh = 0;
    p.cover = null; p.crouch = false; p.h.gun.visible = false;
    p.path = null; this.path = null; this.bestD = Infinity; this.stuckT = 0;
    p.sync();
    if (!this.shopTold && !shop.def.club) { this.shopTold = true; g.hud.toast(`${this.N} entre avec vous et garde la porte. Braquez la caisse : ${this.E} tient les clients et le vigile.`); }
  }

  // Out of the door after him (interiors.leave, once he is on the pavement).
  leaveShop(shop) {
    const g = this.game, p = this.p, pl = g.player;
    if (this.indoor !== shop) {
      // (waiting at the wheel: the engine roars, the door is open)
      if (this.drv && this.drv.wait && g.police.wanted > 0) this.say('joGetIn', true);
      return;
    }
    this.indoor = null; this.covering = null;
    if (!this.active) return;
    p.h.root.visible = true;
    if (p.wounded) {
      g.hud.toast(this.as ? 'Nicolito est resté à terre dans la boutique : les secours l’ont emmené à Édouard-Herriot.' : 'Jo est restée à terre dans la boutique : les secours l’ont emmenée à Édouard-Herriot.');
      this.drop(); this.st = 'off'; this.cooldownT = 420; this.downT = 1;
      return;
    }
    if (p.rag) { p.rag.dispose(); p.rag = null; }
    p.getup = null; p.fly = null;
    const h = pl.heading, fx = Math.sin(h), fz = Math.cos(h), lx = Math.cos(h), lz = -Math.sin(h);
    const L = g.grid.landing(pl.x + lx * 1.1 - fx * 0.5, pl.z + lz * 1.1 - fz * 0.5, 6) || { x: pl.x, z: pl.z };
    p.x = L.x; p.z = L.z; p.y = 0;
    p.heading = p.vh = h;
    p.cover = null; p.crouch = false;
    p.sync();
    this.inside = false; this.path = null; this.bestD = Infinity; this.stuckT = 0; this.farT = 0;
    if (this.heistOn) { this.armedT = 6; if (g.police.wanted) this.say('joOut', true); }
    this.heistOn = false;
  }

  // In a club with him: a step behind him, dancing when he dances (or on
  // the floor), facing him; a word at the door and when he starts.
  thinkClub(p, dt) {
    const g = this.game, pl = g.player, B = this.indoor.B, I = g.interiors;
    p.h.gun.visible = false;
    const lx = pl.x - B.ox, lz = pl.z - B.oz;
    const onFloor = I.current && I.current.def.club && g.nightlife.onFloor(lx, lz);
    const dancing = pl.busy && pl.busyAnim === 'dance';
    // Where to stand: facing him a metre off on the floor, else at his shoulder.
    const side = 1;
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    let tx = onFloor ? pl.x + fx * 1.1 : pl.x + fz * 0.8 * side - fx * 0.5, tz = onFloor ? pl.z + fz * 1.1 : pl.z - fx * 0.8 * side - fz * 0.5;
    if (g.grid.blocked(tx, tz)) { tx = pl.x - fx * 0.9; tz = pl.z - fz * 0.9; }
    const d = dist(p.x, p.z, tx, tz);
    if (d > (onFloor ? 0.7 : 0.35) && !(dancing && d < 0.9)) {
      const a = Math.atan2(tx - p.x, tz - p.z);
      p.heading = dampAngle(p.heading, p.steerFree(a, true, 1), 10, dt);
      p.speed = d > 3 ? 3 : 1.3;
      p.anim = 'walk';
      if (!p.move(dt, true)) p.heading += 1.2;
      return;
    }
    p.speed = 0;
    p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 4, dt);
    if (onFloor || dancing) {
      p.anim = 'dance';
      p.h.danceStyle = dancing && g.nightlife.hype > 8 ? 1 : 2;
      p.h.danceBeat = g.nightlife.beat + 0.03;
      if (dancing && !this.danceSaid) { this.danceSaid = true; this.say('joDance', true, 30); }
    } else {
      p.anim = 'idle';
      this.danceSaid = false;
      if (this.roomT > 1.5 && !this.clubSaid) { this.clubSaid = true; this.say('joClub', false, 120); }
    }
  }

  // She holds the room: standing, gun out, the job on.
  holdsRoom() {
    const g = this.game, p = this.p;
    return !!this.indoor && this.indoor === g.interiors.current && this.heistOn && this.active && !p.wounded && !p.dead && !p.rag && !p.fly;
  }

  // Inside, at the door: calm while he shops; once a gun is out, the room
  // is hers (customers down, the guard and the cashier covered, the police
  // seen coming, shot at when they come in).
  thinkInside(p, dt) {
    const g = this.game, pl = g.player, I = g.interiors, B = this.indoor.B, grid = g.grid;
    // (a game of pool with him: the table moves her)
    if (g.pool && g.pool.holds(p)) { p.h.gun.visible = false; return; }
    this.roomT += dt;
    const zone = B.zones.length ? B.zoneAt(p.z - B.oz) : null;
    if (B.zones.length) p.h.root.visible = zone === I.zoneNow;
    const armed = g.input.aiming() && pl.weapon !== 'fists';
    if (!this.heistOn && (I.alarmed || I.robT > 0 || (armed && pl.aimTarget && pl.aimTarget.kind === 'ped'))) {
      this.heistOn = true;
      this.say('joFloor', true, 3);
    }
    // (a night club: with him on the floor or at the bar, until a gun is out)
    if (this.indoor.def.club && !this.heistOn) { this.thinkClub(p, dt); return; }
    // (back to her post by the door)
    const dPost = dist(p.x, p.z, this.post.x, this.post.z);
    if (dPost > 0.3) {
      const a = Math.atan2(this.post.x - p.x, this.post.z - p.z);
      p.heading = dampAngle(p.heading, p.steerFree(a, true, 1), 10, dt);
      p.speed = dPost > 2 ? 4 : 1.6;
      p.anim = this.heistOn ? 'aim' : 'walk';
      if (!p.move(dt, true)) p.heading += 1.2;
    }
    if (!this.heistOn) {
      p.h.gun.visible = false;
      if (dPost <= 0.3) {
        p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z) * 0.5, 2, dt);
        if (this.roomT > 1.2 && !this.doorSaid) { this.doorSaid = true; this.say('joShop', false, 60); }
      }
      return;
    }
    if (!p.h.gun.visible) { p.h.setGun('pistol'); p.h.gun.visible = true; }
    this.armedT = 6;
    const sees = (q) => (!zone || B.zoneAt(q.z - B.oz) === zone) && dist(p.x, p.z, q.x, q.z) < 16 && grid.lineOfSight(p.x, p.z, q.x, q.z);
    // (the cashiers' hands stay where she sees them: no pump gun)
    for (const t of B.tills) if (t.cashier && !t.cashier.ped.dead && sees(t.cashier.ped)) t.cashier.joAim = g.time;
    // The room: the customers down on their knees, hands on their heads.
    let look = null, threat = null, td = Infinity;
    for (const n of I.npcs) {
      const q = n.ped;
      if (q.dead || q.removed) continue;
      if (n.role === 'customer' && (n.state === 'flee' || n.state === 'browse' || q.state === 'hands') && sees(q)) {
        n.state = 'floor'; q.state = 'floor'; n.floorK = 0; n.loose = 0; q.speed = 0;
        if (!look) look = q;
      }
      // (the guard squaring up, a cop in the door, the cashier's pump gun)
      const hostile = (n.role === 'guard' && n.state === 'hostile') || (n.role === 'cop' && n.state === 'hostile') || n.state === 'armed';
      if (hostile && sees(q)) { const d = dist(p.x, p.z, q.x, q.z); if (d < td) { td = d; threat = n; } }
    }
    let face = look ? Math.atan2(look.x - p.x, look.z - p.z) : Math.atan2(pl.x - p.x, pl.z - p.z) * 0.4;
    if (threat) {
      const q = threat.ped;
      face = Math.atan2(q.x - p.x, q.z - p.z);
      if (threat.role === 'cop') {
        // The police: she fires.
        p.shootCd = (p.shootCd || 0) - dt;
        if (p.shootCd <= 0 && dPost < 1.5) {
          p.shootCd = rand.range(0.45, 1);
          p.heading = face;
          g.weapons.npcShoot(p, q, 0.42 * clamp(1.3 - td / 30, 0.5, 1.1));
          this.say('joCombat', false, 4);
        }
      } else {
        // The guard, the cashier with the gun: covered until they give up.
        if (this.covering !== threat) { this.covering = threat; this.coverT = 0; this.say(threat.role === 'guard' ? 'joGuard' : 'joClerk', true, 2); }
        this.coverT += dt;
        threat.joAim = g.time;
        if (threat.role === 'guard' && this.coverT > 0.8) {
          threat.state = 'floor'; q.state = 'floor'; threat.floorK = 0; threat.loose = 0; q.h.gun.visible = false; q.speed = 0;
          if (g.speech) g.speech.say(q, 'guardGiveUp', { cd: 2, force: true });
          this.covering = null;
        }
      }
    } else this.covering = null;
    // The police are coming: a word before they burst in.
    if (g.police.wanted > 0 && I.copsT > 12 && I.copWaves < 3 && this.warnWave !== I.copWaves) {
      this.warnWave = I.copWaves;
      this.say('joCopsComing', true);
    }
    if (dPost <= 0.3) { p.anim = 'aim'; p.heading = dampAngle(p.heading, face, 8, dt); }
  }

  // A cop inside who sees her may take aim at her instead (interiors.js).
  indoorTarget(c) {
    if (!this.holdsRoom()) return null;
    const p = this.p, d = dist(c.x, c.z, p.x, p.z);
    if (d > 16 || rand() > 0.4 || !this.game.grid.lineOfSight(c.x, c.z, p.x, p.z)) return null;
    return p;
  }

  // ---- Every frame ---------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player;
    if (g.input.hit('KeyU') && !g.phone.open && !this.swapping && !g.paused) this.trySwap();
    if (this.keepWheel && !g.missions.active) this.keepWheel = false;
    if (this.cooldownT > 0) this.cooldownT -= dt;
    if (this.st === 'off') return;
    if (this.st === 'coming') {
      if (g.interior) return;
      if ((this.comeT -= dt) > 0) return;
      if (!this.spawn(28, 42)) { this.comeT = 2; return; }
      this.st = 'with'; this.order = 'follow'; this.hold = null;
      this.helloT = 0;
      return;
    }
    if (this.st === 'lost') {
      // Left far behind: she comes back once he is on foot and still for a bit.
      const still = (!pl.vehicle || this.waitingCar()) && !g.interior && pl.speed < 2 && !pl.dead && !pl.swim;
      this.rejoinT = still ? this.rejoinT + dt : 0;
      if (this.rejoinT > 4 && this.spawn(26, 38)) { this.st = 'with'; this.order = 'follow'; this.hold = null; g.hud.toast(`${this.N} : « Je te rejoins, je suis à deux rues. »`); }
      return;
    }
    const p = this.p;
    if (!p || p.removed) { this.st = 'off'; this.p = null; return; }
    if (p.dead) { this.p = null; this.st = 'off'; this.cooldownT = 600; this.downT = 1; return; }
    if (p.inTram) return; // (riding the tram with him: systems/tram.js carries her)
    // (in a car going into the river: plunge.js gets her out)
    if (p.inVehicle && p.inVehicle.plunge) return;
    // Indoors: with him by the door (thinkInside), or waiting out in the
    // street (at the wheel, or by the door) and there when he comes out.
    if (g.interior) {
      this.inside = true;
      if (this.indoor === g.interior && p.wounded) this.updateDown(p, dt);
      else this.helpOn = false;
      return;
    }
    if (this.inside) {
      this.inside = false;
      if (!p.wounded && !p.inVehicle && dist(p.x, p.z, pl.x, pl.z) > 4) this.catchUp(2, 5);
    }
    // The wanted level: a word when it starts, and when they are clear.
    const w = g.police.wanted;
    if (w > 0 && this.wanted === 0) this.say('joWanted', true);
    else if (w === 0 && this.wanted > 0) this.say('joLost', false, 10);
    this.wanted = w;
    if (this.helloT >= 0 && this.st === 'with' && dist(p.x, p.z, pl.x, pl.z) < 6) {
      this.helloT = -1; this.say('joHello', true);
      if (!this.swapTold) { this.swapTold = true; g.hud.toast('U : jouer Jo (et revenir à Nicolito). Téléphone (T), Jo : elle a un coup à proposer.'); }
    }
    if (this.kill) { if (this.kill.dead) this.say('joKill', false, 6); this.kill = null; }
    if (p.wounded) { this.updateDown(p, dt); return; }
    this.helpOn = false;
    if (p.inVehicle && p.inVehicle.driver === p && this.drv) { this.drive(p, p.inVehicle, dt); return; }
    if (p.inVehicle) {
      // J at the wheel, stopped: she takes it.
      const v = p.inVehicle;
      if (g.input.hit('KeyJ') && pl.vehicle === v && v.driver === 'player' && !pl.dead && !g.phone.open && !this.swapping) {
        if (v.def.bike || v.isBoat || v.isHeli) this.say('joNoBike', true);
        else if (v.speed > 2 || pl.hotwire) this.say('joStopFirst', true);
        else this.swap(true);
      }
      this.ride(p, v, dt);
      return;
    }
    if (this.st !== 'with') return;
    // Orders: J, on foot.
    if (g.input.hit('KeyJ') && !pl.vehicle && !pl.dead && !g.phone.open) {
      if (this.order === 'follow') { this.order = 'hold'; this.hold = { x: p.x, z: p.z }; this.say('joHold', true); }
      else { this.order = 'follow'; this.hold = null; this.say('joFollow', true); }
      pl.gest = 'hail'; pl.gestT = 0.8;
    }
    // Far behind (he drove off, took a boat, a taxi, the metro): set down
    // close by out of sight once he is on foot, else gone for a while.
    const dP = dist(p.x, p.z, pl.x, pl.z);
    const away = this.order === 'follow' && dP > 55 && !p.rag && !p.fly;
    this.farT = away ? this.farT + dt : 0;
    if (away && this.farT > 4) {
      if ((!pl.vehicle || this.waitingCar()) && !pl.swim && !this.seen(p.x, p.z)) this.catchUp(8, 14);
      else if (dP > 160 && this.farT > 25 && !this.seen(p.x, p.z)) { this.drop(); this.st = 'lost'; this.rejoinT = 0; }
    }
    // (he is told to leave her: she walks in after a while if he is too far)
    if (this.order === 'hold' && dP > 250) { this.order = 'follow'; this.hold = null; }
  }

  // On the ground: E held by her gets her up; else the SAMU takes her.
  updateDown(p, dt) {
    const g = this.game, pl = g.player;
    this.downT += dt;
    if (p.rag && p.rag.physical && !p.rag.down && this.downT - this.kickAt > 1.6 && this.downT < 12) {
      // (still on her feet, propped up against something: away from it)
      this.kickAt = this.downT;
      const n = g.grid.wallNormal ? g.grid.wallNormal(p.x, p.z) : null;
      let near = null, nd = 4;
      for (const v of g.vehicles) { const dv = dist(v.x, v.z, p.x, p.z); if (dv < nd) { nd = dv; near = v; } }
      this.fall(p, near ? { x: p.x - near.x, z: p.z - near.z } : n);
    }
    const near = !pl.vehicle && !pl.dead && dist(p.x, p.z, pl.x, pl.z) < 1.8;
    if (near) {
      this.helpOn = true;
      if (g.input.key('KeyE')) {
        this.revT += dt;
        pl.speed = 0; pl.vx = pl.vz = 0;
        if (!g.hud.helpLocked) g.hud.help(`${this.N} : on ${this.LA} relève… ${Math.min(99, Math.round(this.revT / 1.6 * 100))} %`);
        if (this.revT >= 1.6) {
          p.wounded = false; p.bleedT = 0; p.health = 70;
          this.revT = 0; this.downT = 0;
          g.audio.pass && g.audio.pass();
          this.say('joUp', true);
        }
      } else {
        this.revT = Math.max(0, this.revT - dt);
        if (!g.hud.helpLocked) g.hud.help(`E (maintenu) : relever ${this.N}`);
      }
    } else this.revT = 0;
    // (taken to hospital: when nobody sees, after a minute)
    if (this.downT > 60 && (!this.seen(p.x, p.z) || dist(p.x, p.z, pl.x, pl.z) > 40 || this.downT > 120)) {
      g.hud.toast(this.as ? 'Le SAMU a emmené Nicolito à l’hôpital Édouard-Herriot. Il s’en remettra.' : 'Le SAMU a emmené Jo à l’hôpital Édouard-Herriot. Elle s’en remettra.');
      this.drop(); this.st = 'off'; this.cooldownT = 420; this.downT = 1;
    }
  }
}
