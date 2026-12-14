// An arrest played out to the end, as in GTA 6: no more cut to black once
// the cuffs are on. The officer stands him up, walks him by the arm to the
// patrol car, opens the back door, a hand on his head, in he goes; the
// door shuts, the officer takes the wheel and the car pulls away towards
// the station (then the fade to the commissariat, as before).
// On the way to the car he can struggle (Space, again and again): a shove
// and he runs, cuffed behind the back, wanted for it. Jo, if she is with
// him, may not let them take him: she runs in and floors the officer.
// Cuffed and loose, he can't hold a gun or take a car: Jo picks the cuffs
// open, or alone, out of the police's sight, he works them loose with a
// pin (E held).
//
// The car is taken off the police's list for the time it is used (nobody
// else drives it); a car with a driver already at the wheel keeps him.

import { makeRng, dist, dampAngle, clamp } from '../util.js';
import { Driver } from './traffic.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xa77e57);
const WALK = 1.25; // m/s, his arm held
const STAND = 0.7; // up off his knees
const RIDE = 7; // seconds of the drive before the fade
const PIN = 3.5; // seconds to work the cuffs open alone

export class Arrest {
  constructor(game) {
    this.game = game;
    this.A = null;
    this.owned = null; // the car taken off the police list
  }

  reset() {
    const g = this.game, v = this.owned;
    if (v && !v.removed) g.removeVehicle(v);
    this.A = null; this.owned = null;
  }

  get car() { return this.A ? this.A.v : null; }

  // ---- Choosing the car and the way to it ------------------------------
  pickCar(cop) {
    const g = this.game, pl = g.player;
    let best = null, bd = 48;
    for (const v of g.police.units) {
      if (v.dead || v.removed || v.plunge || v.isBoat || v.isHeli || v.def.bike || !v.seats || v.seats.length < 3) continue;
      if (v.driver === 'player') continue;
      const d = dist(v.x, v.z, pl.x, pl.z) - (v === cop.unit ? 8 : 0); // (his own car first)
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  // The back door on the side nearer him (the other if that one is up
  // against something): its seat and the spot in front of it.
  doorOf(v, pl) {
    const g = this.game, grid = g.grid;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const near = (pl.x - v.x) * rx + (pl.z - v.z) * rz >= 0 ? 1 : -1;
    for (const side of [near, -near]) {
      let idx = -1;
      for (let i = 2; i < v.seats.length; i++) if (Math.sign(v.seats[i].x) === side) { idx = i; break; }
      if (idx < 0) idx = Math.min(2, v.seats.length - 1);
      const s = v.seats[idx], off = v.halfW + 0.5;
      const x = v.x + rx * off * side + fx * s.z, z = v.z + rz * off * side + fz * s.z;
      if (grid.blocked(x, z)) continue;
      if (g.vehicles.some((o) => o !== v && !o.removed && o.contains && o.contains(x, z, 0.3))) continue;
      return { side, idx, x, z };
    }
    return null;
  }

  route(x0, z0, x1, z1) {
    const grid = this.game.grid;
    if (dist(x0, z0, x1, z1) > 60) return null;
    if (grid.clearPath(x0, z0, x1, z1, 0.3)) return [{ x: x0, z: z0 }, { x: x1, z: z1 }];
    const P = grid.findPath(x0, z0, x1, z1, 6000, 0.5);
    if (!P || P.length < 2) return null;
    P.push({ x: x1, z: z1 });
    return P;
  }

  // The cuffs are on (player.js updateCuffed): to the car, or false (no
  // car about, indoors…) and the old cut to the station.
  begin(c) {
    const g = this.game, pl = g.player, cop = c.cop;
    if (g.interior || !cop || cop.dead || cop.removed || cop.rag || cop.downed) return false;
    const v = this.pickCar(cop);
    if (!v) return false;
    const door = this.doorOf(v, pl);
    if (!door) return false;
    const path = this.route(pl.x, pl.z, door.x, door.z);
    if (!path) return false;
    c.arrest = true;
    this.A = { ph: 'stand', t: 0, cop, v, side: door.side, idx: door.idx, path, wi: 1, str: 0, tries: 0, again: !!c.again, walkT: 0, jo: null };
    // (the car is the arrest's now: off the chase, its crew left on foot)
    const i = g.police.units.indexOf(v);
    if (i >= 0) g.police.units.splice(i, 1);
    this.owned = v;
    v.siren = false; v.ai && (v.ai.mode = 'stop');
    for (const o of g.police.cops) if (o.unit === v && o !== cop) o.unit = null;
    cop.unit = null;
    if (g.speech) g.speech.say(cop, 'escort', { force: true, cd: 2 });
    g.police.radio('Individu interpellé, on le ramène au commissariat.', 2);
    return true;
  }

  // No patrol car near (a motorbike officer, a foot patrol): one is called
  // and he waits on his knees for it. False when it is no use (indoors, the
  // officer down, waited too long): the old cut to the station.
  wait(c) {
    const g = this.game, P = g.police, cop = c.cop;
    if (g.interior || !cop || cop.dead || cop.removed || cop.rag || cop.downed) return false;
    if (c.waitT === undefined) {
      c.waitT = c.t;
      P.spawnCd = 0;
      c.called = P.spawnUnit();
      if (!c.called) return false;
      if (g.speech) g.speech.say(cop, 'callCar', { force: true, cd: 2 });
      P.radio('Interpellation : demande une voiture pour le transport.', 2);
    }
    if (!g.hud.helpLocked) g.hud.help('Menotté : une voiture de patrouille arrive…');
    return c.t - c.waitT < 45 && !!c.called && !c.called.dead && !c.called.removed;
  }

  // ---- The player's side ------------------------------------------------
  updatePlayer(dt) {
    const g = this.game, pl = g.player, A = this.A, h = pl.h;
    if (!A) { pl.cuffed = null; return; }
    A.t += dt;
    g.police.spawnCd = Math.max(g.police.spawnCd, 2); // (no more units racing in)
    const cop = A.cop, v = A.v;
    const copOk = cop && !cop.dead && !cop.removed && !cop.rag && !cop.fly && !cop.downed && !cop.getup;
    const carOk = !v.dead && !v.removed && !v.plunge && v.driver !== 'player';
    const onFoot = A.ph === 'stand' || A.ph === 'walk' || A.ph === 'door';
    if (onFoot && !copOk) { this.escape('lost'); return; }
    if (onFoot && !carOk) {
      // (the car gone: burnt, towed, taken: the old way to the station)
      this.A = null; this.giveBack(v);
      pl.cuffed.arrest = false; pl.cuffed.done = true;
      g.busted();
      return;
    }
    pl.vx = pl.vz = 0;
    h.gun.visible = false;
    if (A.ph === 'stand') {
      // Off his knees, the officer's hand under his arm.
      const k = 1 - Math.min(1, A.t / STAND);
      this.copBehind(dt, 0.6, 0);
      h.animate(dt, 0, 'cuffed', k);
      this.place();
      if (A.t >= STAND) { A.ph = 'walk'; A.t = 0; }
      return;
    }
    if (A.ph === 'walk') {
      A.walkT += dt;
      const door = this.doorOf(v, pl) || { x: A.path[A.path.length - 1].x, z: A.path[A.path.length - 1].z, side: A.side, idx: A.idx };
      if (A.wi >= A.path.length - 1) { A.side = door.side; A.idx = door.idx; }
      const last = A.wi >= A.path.length - 1;
      const tgt = last ? door : A.path[A.wi];
      const d = dist(pl.x, pl.z, tgt.x, tgt.z);
      if (!last && d < 0.6) A.wi++;
      if ((last && d < 0.3) || A.walkT > 25) {
        if (A.walkT > 25) { pl.x = door.x; pl.z = door.z; }
        A.ph = 'door'; A.t = 0;
        v.openDoor(A.side, false, 4);
        g.audio.door && g.audio.door();
        return;
      }
      const sp = Math.min(WALK, d * 3 + 0.3);
      pl.heading = dampAngle(pl.heading, Math.atan2(tgt.x - pl.x, tgt.z - pl.z), 5, dt);
      pl.x += Math.sin(pl.heading) * sp * dt; pl.z += Math.cos(pl.heading) * sp * dt;
      pl.collide();
      pl.speed = sp;
      this.copBehind(dt, 0.62, 0.3, sp);
      h.animate(dt, sp, 'escorted');
      this.place();
      this.struggle(dt);
      return;
    }
    if (A.ph === 'door') {
      // Facing the open door, a hand on his head, folded in.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
      const into = Math.atan2(-rx * A.side, -rz * A.side);
      pl.heading = dampAngle(pl.heading, into, 8, dt);
      this.copBehind(dt, 0.55, 0.45, 0);
      if (A.t < 0.5) {
        h.animate(dt, 0, 'escorted');
        this.place();
        return;
      }
      if (!pl.vehicle) {
        pl.vehicle = v; pl.seatIdx = A.idx;
        pl.onCar = null; pl.climbCar = null;
        if (g.cover.active) g.cover.leave();
        void fx; void fz;
      }
      this.seat(dt);
      if (A.t >= 1.05) {
        v.closeDoors();
        g.audio.door && g.audio.door();
        g.hud.big('ARRÊTÉ', '', 4);
        g.audio.fail();
        if (g.missions.active) g.missions.fail('Vous avez été arrêté.');
        A.ph = 'crew'; A.t = 0;
        if (g.partner && g.partner.active && g.partner.p && dist(g.partner.p.x, g.partner.p.z, pl.x, pl.z) < 40) g.partner.say('joArrested', true);
      }
      return;
    }
    if (A.ph === 'crew') {
      // The officer round to the front and in.
      this.seat(dt);
      if (!cop || cop.dead || cop.removed || cop.inVehicle === v) { this.drive(dt); }
      else this.copIn(dt);
      return;
    }
    if (A.ph === 'ride') {
      this.seat(dt);
      this.drive(dt);
      if (!g.hud.helpLocked) g.hud.help('En route pour le commissariat…');
      if (A.t >= RIDE && !A.ended) {
        A.ended = true;
        g.endLife('ARRÊTÉ', 'commissariat', 0.12, 'Commissariat : armes confisquées, amende payée', { ride: true });
      }
    }
  }

  place() {
    const pl = this.game.player;
    pl.h.root.position.set(pl.x, 0, pl.z);
    pl.h.root.rotation.set(0, pl.heading, 0);
  }

  // In the back seat: the arms stay behind him.
  seat(dt) {
    const g = this.game, pl = g.player, v = this.A.v;
    pl.x = v.x; pl.z = v.z; pl.y = v.y || 0; pl.speed = v.speed;
    v.seat(pl.h, this.A.idx, dt);
    const h = pl.h;
    h.armL.rotation.x = h.armR.rotation.x = 0.45; h.armL.rotation.z = 0.32; h.armR.rotation.z = -0.32;
    h.elbowL.rotation.x = h.elbowR.rotation.x = -0.75;
    h.head.rotation.x = 0.22;
    h.gun.visible = false;
    if (v.speed > 0.5) g.audio.engine(true, clamp(v.speed / v.def.maxSpeed, 0, 1), 0.3, 'car');
  }

  // The officer a step behind, a hand on his arm.
  copBehind(dt, back, side, sp = 0) {
    const pl = this.game.player, c = this.A.cop;
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    const bx = pl.x - fx * back + fz * side, bz = pl.z - fz * back - fx * side;
    const k = Math.min(1, dt * 6);
    c.x += (bx - c.x) * k; c.z += (bz - c.z) * k;
    c.heading = c.vh = dampAngle(c.heading, pl.heading, 8, dt);
    c.speed = sp; c.anim = sp > 0.2 ? 'walk' : 'idle';
    c.cover = null; c.crouch = false;
    c.h.gun.visible = false;
  }

  // Round the bonnet to the driver's door (or the front passenger's when a
  // colleague is at the wheel), then in.
  copIn(dt) {
    const g = this.game, A = this.A, v = A.v, c = A.cop;
    const busy = v.driver && v.driver !== 'player' && !v.driver.dead && v.driver.inVehicle === v;
    const side = busy ? -1 : 1;
    const s = v.seats[busy ? 1 : 0];
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const off = v.halfW + 0.55;
    const tx = v.x + rx * off * side + fx * s.z, tz = v.z + rz * off * side + fz * s.z;
    const d = dist(c.x, c.z, tx, tz);
    if (d > 0.4 && A.t < 5) {
      c.speed = 1.7; c.anim = 'walk';
      c.heading = c.vh = dampAngle(c.heading, Math.atan2(tx - c.x, tz - c.z), 8, dt);
      const nx = c.x + Math.sin(c.heading) * 1.7 * dt, nz = c.z + Math.cos(c.heading) * 1.7 * dt;
      // (round the car, not through it)
      if (!v.contains(nx, nz, 0.25) && !g.grid.blocked(nx, nz)) { c.x = nx; c.z = nz; }
      else { c.heading = c.vh = c.heading + (side > 0 ? 0.9 : -0.9) * dt * 4; c.x += Math.sin(c.heading) * 1.2 * dt; c.z += Math.cos(c.heading) * 1.2 * dt; }
      if (A.t > 0.4 && A.t < 0.6) v.openDoor(side, true, 1.2);
      return;
    }
    // In.
    const i = g.police.cops.indexOf(c);
    if (i >= 0) g.police.cops.splice(i, 1);
    c.speed = 0; c.state = 'idle';
    c.inVehicle = v;
    if (!v.crew) v.crew = [];
    if (busy) { if (!v.crew.includes(v.driver)) v.crew.unshift(v.driver); v.crew.push(c); }
    else { v.driver = c; v.crew = v.crew.filter((o) => o !== c && o.inVehicle === v); v.crew.unshift(c); }
    c.sync();
    v.closeDoors();
    g.audio.door && g.audio.door();
    if (!v.ai) v.ai = new Driver(v, { mode: 'cruise', cruise: 11 });
    v.ai.mode = 'cruise'; v.ai.cruise = 11; v.ai.target = null;
    A.ph = 'ride'; A.t = 0;
  }

  drive(dt) {
    const g = this.game, v = this.A.v;
    if (!v.driver || v.driver === 'player' || v.dead) { v.physics && v.physics(dt, { throttle: 0, steer: 0, handbrake: true }, g.grid); return; }
    if (!v.ai) v.ai = new Driver(v, { mode: 'cruise', cruise: 11 });
    v.ai.mode = 'cruise'; v.ai.cruise = 11;
    v.ai.drive(dt, g);
    if (this.A.ph === 'crew') { this.A.ph = 'ride'; this.A.t = 0; }
  }

  // Space again and again: he fights the grip.
  struggle(dt) {
    const g = this.game, pl = g.player, A = this.A, input = g.input;
    if (A.again || A.tries >= 2) {
      if (!g.hud.helpLocked) g.hud.help(A.again ? 'Menotté, tenu serré : pas moyen de se dégager' : 'Le policier vous tient fermement');
      return;
    }
    const fit = (g.stats.fitness || 0) / 100;
    if (input.hit('Space')) {
      A.str += 0.13 * (1 + fit * 0.4);
      pl.h.flinch(Math.cos(pl.heading) * (rnd() < 0.5 ? 1 : -1), -Math.sin(pl.heading), 0.25, 'chest', pl.heading);
      if (g.audio.noiseBurst) g.audio.noiseBurst(0.06, 700, 0.06, 1.1);
      if (A.str > 0.25 && rnd() < 0.3 && g.speech) g.speech.say(A.cop, 'escortStruggle', { cd: 2.5 });
    }
    A.str = Math.max(0, A.str - dt * 0.32);
    if (!g.hud.helpLocked) {
      const n = clamp(Math.round(A.str * 10), 0, 10);
      g.hud.help(`Espace (à répétition) : se débattre  [${'■'.repeat(n)}${'□'.repeat(10 - n)}]`);
    }
    if (A.str >= 1) {
      A.str = 0; A.tries++;
      const chance = 0.45 + fit * 0.3 + (pl.health > 60 ? 0.1 : 0);
      if (rnd() < chance) { this.escape('struggle'); return; }
      // (slammed back into line)
      pl.hurt(4);
      g.audio.punch();
      g.cam.shake = Math.max(g.cam.shake || 0, 0.15);
      if (g.speech) g.speech.say(A.cop, 'escortHold', { force: true, cd: 1 });
    }
  }

  // The police car back on the police's list (nobody took him away in it).
  giveBack(v) {
    const g = this.game;
    if (v && !v.removed && !v.dead && !g.police.units.includes(v)) g.police.units.push(v);
    this.owned = null;
  }

  // Loose, the cuffs still on.
  escape(why) {
    const g = this.game, pl = g.player, A = this.A;
    if (!A) return;
    const c = A.cop;
    if (why === 'struggle' && c && !c.dead && !c.removed) {
      // A shoulder into him and away.
      const ux = (c.x - pl.x) || -Math.sin(pl.heading), uz = (c.z - pl.z) || -Math.cos(pl.heading), l = Math.hypot(ux, uz) || 1;
      c.fly = { vx: ux / l * 3.4, vz: uz / l * 3.4, vy: 0.7, spin: 1.3 };
      g.audio.punch();
      g.cam.shake = Math.max(g.cam.shake || 0, 0.2);
    }
    if (c && !c.removed) c.state = 'chase';
    if (A.ph === 'door' || pl.vehicle === A.v) { pl.vehicle = null; pl.seatIdx = 0; g.scene.add(pl.h.root); }
    this.giveBack(A.v);
    this.A = null;
    pl.cuffed = null;
    pl.cuffs = { t: 0, pin: 0, told: 0 };
    pl.h.body.rotation.set(0, 0, 0); pl.h.body.position.set(0, 0, 0);
    g.police.crime(2, pl.x, pl.z, 'cop');
    if (g.police.wanted < 2) g.police.setWanted(2, pl.x, pl.z);
    g.police.lastSeen = { x: pl.x, z: pl.z };
    g.police.arrest = 0;
    g.hud.toast(why === 'jo' ? `${g.partner.N} a plaqué le policier : courez ! (menotté)` : 'Vous vous êtes dégagé : courez ! Menotté, pas d’arme ni de volant.');
    g.stats.escapes = (g.stats.escapes || 0) + 1;
    if (g.speech && c && !c.dead) g.speech.say(c, 'escaped', { force: true, cd: 1 });
  }

  // ---- Cuffed and loose (player.js updateCuffRun) ------------------------
  // E held, still, out of the police's sight: a pin in the lock.
  pinUpdate(dt) {
    const g = this.game, pl = g.player, C = pl.cuffs, input = g.input;
    C.t += dt;
    const jo = C.jo;
    if (jo) { if (!g.hud.helpLocked) g.hud.help(`${g.partner.N} crochète vos menottes…`); return; }
    const held = input.key('KeyE') && pl.speed < 0.5;
    if (!held) { C.pin = Math.max(0, C.pin - dt * 2); if (!g.hud.helpLocked) g.hud.help(g.police.seen ? 'Menotté : semez la police' : 'Menotté : E maintenu (immobile) pour crocheter les menottes'); return; }
    if (g.police.wanted > 0 && g.police.seen) {
      if (!g.hud.helpLocked) g.hud.help('Pas sous les yeux de la police !');
      return;
    }
    C.pin += dt;
    if (!g.hud.helpLocked) g.hud.help(`Crochetage des menottes… ${Math.min(99, Math.round((C.pin / PIN) * 100))} %`);
    if (C.pin >= PIN) this.uncuff('pin');
  }

  uncuff(by) {
    const g = this.game, pl = g.player;
    if (!pl.cuffs) return;
    pl.cuffs = null;
    g.audio.tone && g.audio.tone(1800, 0.05, 0.05, 'square');
    g.hud.toast(by === 'jo' ? `${g.partner.N} vous a retiré les menottes.` : 'Les menottes sont tombées. Libre.');
  }

  // ---- Jo -----------------------------------------------------------------
  // From Partner.think: true while she is busy with it.
  joUpdate(P, p, dt) {
    const g = this.game, pl = g.player, A = this.A;
    if (p.wounded || p.inVehicle || p.rag || p.fly || P.order !== 'follow') return false;
    if (A && (A.ph === 'stand' || A.ph === 'walk') && !A.again) {
      const c = A.cop;
      const d = dist(p.x, p.z, c.x, c.z);
      if (!A.jo) {
        if (d > 45) return false;
        A.jo = { t: 0, said: false };
      }
      const J = A.jo;
      J.t += dt;
      if (J.t < 0.9) { p.speed = 0; p.anim = 'idle'; p.heading = dampAngle(p.heading, Math.atan2(c.x - p.x, c.z - p.z), 8, dt); return true; }
      if (!J.said) { J.said = true; P.say('joBreakout', true, 2); }
      if (d > 1.25 && J.t < 14) { P.goTo(p, c.x, c.z, 6.4, dt, 'run'); return true; }
      if (d > 1.25) return false;
      // Into him at full tilt.
      const ux = (c.x - p.x) / (d || 1), uz = (c.z - p.z) / (d || 1);
      c.fly = { vx: ux * 5.2, vz: uz * 5.2, vy: 1.1, spin: 1.6 };
      g.audio.punch();
      this.escape('jo');
      return true;
    }
    const C = pl.cuffs;
    if (C && !pl.vehicle && !g.interior) {
      const dP = dist(p.x, p.z, pl.x, pl.z);
      // (not under the police's eyes: till then she fights or runs with him)
      const watched = g.police.wanted > 0 && (g.police.seen || g.police.cops.some((c) => !c.dead && !c.rag && !c.downed && dist(c.x, c.z, pl.x, pl.z) < 14));
      if (dP > 30 || watched) { C.jo = null; return false; }
      if (!C.jo) { C.jo = { t: 0 }; P.say('joUncuffGo', false, 8); }
      const J = C.jo;
      const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
      const bx = pl.x - fx * 0.55, bz = pl.z - fz * 0.55;
      if (dist(p.x, p.z, bx, bz) > 0.45 || pl.speed > 0.8) { J.t = 0; P.goTo(p, bx, bz, dP > 6 ? 5.8 : 2.4, dt); return true; }
      J.t += dt;
      p.speed = 0; p.anim = 'pocket';
      p.heading = dampAngle(p.heading, pl.heading, 10, dt);
      if (J.t >= 1.6) { this.uncuff('jo'); P.say('joUncuff', true, 3); }
      return true;
    }
    return false;
  }
}
