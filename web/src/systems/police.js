// Wanted level (1–5 stars), witnesses, pursuit units, cops on foot,
// helicopter, evasion, arrest.

import * as THREE from 'three';
import { Vehicle, fitsAt } from '../entities/vehicle.js';
import { Ped } from './peds.js';
import { Driver } from './traffic.js';
import { COP_OUTFIT } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { rand, dist, clamp, wrapAngle, dampAngle, lerp } from '../util.js';
import { dragUpdate } from './downed.js';
import { buildHeli } from '../entities/heliModel.js';
import { WEATHER } from './weather.js';
import { LETHAL } from './weapons.js';

let TORCH_GEO = null;

const _hl = new THREE.Vector3(), _hb = new THREE.Vector3(), _hd = new THREE.Vector3(0, -1, 0);

const UNITS = [0, 1, 2, 3, 4, 5];
const COP_ACC = [0, 0, 0.18, 0.26, 0.34, 0.42];
// Intervention group (5 stars): dark kit, helmets, rifles.
const SWAT_OUTFIT = { ...COP_OUTFIT, role: 'swat', top: 0x23272e, bottom: 0x1d2026, hat: 0x15171b, shoes: 0x0b0b0b };

export class PoliceSystem {
  constructor(game) {
    this.game = game;
    this.wanted = 0;
    this.seen = false;
    this.lastSeen = null;
    this.evade = 0;
    this.units = []; // vehicles
    this.cops = []; // peds on foot
    this.spawnCd = 0;
    this.arrest = 0;
    this.heli = null;
    // The helicopter's searchlight, made once and kept in the scene: a
    // light appearing later would make every material recompile its
    // shaders (a freeze of seconds on Windows).
    this.heliSpot = new THREE.SpotLight(0xffffff, 0, 140, 0.22, 0.5, 1);
    this.heliSpot.position.set(0, -50, 0);
    game.scene.add(this.heliSpot, this.heliSpot.target);
    // The torch of the cops at night (same: there from the start).
    this.torchLight = new THREE.SpotLight(0xfff1d0, 0, 30, 0.38, 0.5, 1.2);
    this.torchLight.position.set(0, -50, 0);
    game.scene.add(this.torchLight, this.torchLight.target);
    this.sirenLevel = 0;
    this.crimeCd = 0;
  }

  get evadeNeeded() { return 9 + this.wanted * 3; }
  // Radius of the zone being searched around the last sighting (grows as you slip away).
  get searchRadius() { return 28 + this.wanted * 8 + this.evade * 2.5; }

  // A point to comb inside the search zone, re-picked when reached or stale.
  searchPoint(o) {
    const g = this.game, ls = this.lastSeen || { x: g.player.x, z: g.player.z };
    const s = o.search;
    if (!s || s.ls !== ls || g.time > s.until || dist(o.x, o.z, s.x, s.z) < 8) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * this.searchRadius * 0.85;
      o.search = { x: ls.x + Math.sin(a) * r, z: ls.z + Math.cos(a) * r, until: g.time + rand.range(8, 15), ls };
    }
    return o.search;
  }

  // The police radio, heard as GTA's scanner: the crime and where, the
  // suspect's car, contact lost and found again, the end of the search.
  radio(text, cd = 9) {
    const g = this.game;
    if (cd && (this.radioAt || -99) > g.time - cd) return false;
    this.radioAt = g.time;
    g.hud.toast(`Radio police : « ${text} »`);
    if (g.audio.radio) g.audio.radio();
    return true;
  }

  where(x, z) {
    const n = this.game.world.zoneName(x, z);
    if (/^(Rue|Place|Quai|Cours|Avenue|Pont|Passage|Montée|Impasse|Boulevard|Allée)\b/.test(n)) return n[0].toLowerCase() + n.slice(1);
    if (n === 'Le Rhône' || n === 'La Saône') return 'sur ' + n[0].toLowerCase() + n.slice(1);
    return 'secteur ' + n;
  }

  suspect() {
    const v = this.game.player.vehicle;
    if (!v) {
      if (this.game.partner && this.game.partner.as) return 'une femme à pied';
      // (what the witnesses saw him wear, systems/wardrobe.js)
      const pl = this.game.player, w = this.game.wardrobe ? this.descWords ?? this.game.wardrobe.words() : '';
      if (pl.h.maskOn) return 'un homme cagoulé, à pied';
      return w ? `un homme à pied, ${w}` : 'un homme à pied';
    }
    const name = VEH_NAMES[v.type] || 'un véhicule';
    if (NO_COLOUR.has(v.type) || !v.bodyMat) return name;
    return name + ' ' + colourName(v.bodyMat.color.getHex(), name.startsWith('une'));
  }

  heading() {
    const pl = this.game.player, v = pl.vehicle || pl;
    const vx = v.vx || 0, vz = v.vz || 0;
    if (Math.hypot(vx, vz) < 2) return '';
    const a = Math.atan2(vx, -vz);
    return ', direction ' + ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'][Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
  }

  // A cop on foot nearby blows the whistle (the chase begins).
  whistle() {
    const g = this.game, pl = g.player, peds = g.peds && g.peds.list;
    if (!peds) return;
    let best = null, bd = 2500;
    for (const p of peds) {
      if (!p.cop || p.dead || p.inVehicle) continue;
      const d = (p.x - pl.x) ** 2 + (p.z - pl.z) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    if (best) g.audio.play('whistle', { x: best.x, z: best.z, vol: 0.9, ref: 5, max: 120, vary: 0.04 });
  }

  // Each frame (from update): what changed since the last call.
  radioTick(dt) {
    const g = this.game, pl = g.player, w = this.wanted;
    const was = this.radioWanted || 0;
    this.radioWanted = w;
    if (g.interior) return;
    if (w === 0) {
      if (was > 0) this.radio('Fin des recherches, on lève le dispositif.', 0);
      this.radioSeen = false; this.lostT = 0;
      return;
    }
    if (was === 0) {
      this.whistle();
      const what = CRIME_NAMES[this.lastCrime] || 'Incident';
      this.radio(`${what} signalé ${this.where(pl.x, pl.z)}. Suspect : ${this.suspect()}.`, 0);
      this.radioSeen = this.seen; this.lostT = 0; this.radioVeh = pl.vehicle;
      return;
    }
    if (w > was) {
      this.radio(w >= 4 ? 'Suspect extrêmement dangereux, envoyez l’hélicoptère !' : w === 3 ? 'Le suspect est armé et dangereux, demande de renforts !' : 'Ça dégénère, toutes les unités du secteur !', 3);
    }
    if (this.seen) {
      if (!this.radioSeen && this.lostT > 6) this.radio(`Contact visuel ! ${cap(this.suspect())}, ${this.where(pl.x, pl.z)}${this.heading()}.`, 4);
      else if (pl.vehicle && pl.vehicle !== this.radioVeh) this.radio(`Il change de véhicule : ${this.suspect()} !`, 4);
      this.radioSeen = true; this.lostT = 0; this.radioVeh = pl.vehicle;
    } else {
      this.lostT += dt;
      if (this.radioSeen && this.lostT > 5) {
        this.radioSeen = false;
        const ls = this.lastSeen || pl;
        this.radio(`Contact perdu ${this.where(ls.x, ls.z)}. On ratisse le secteur.`, 4);
      }
    }
  }

  setWanted(level, x, z) {
    level = clamp(Math.round(level), 0, 5);
    // (wanted from nothing while masked: nobody has seen the face)
    if (level > 0 && this.wanted === 0) {
      this.faceless = !!this.game.player.h.maskOn;
      // (his clothes as the witnesses describe them: a new look out of
      // sight, and they only know him up close, systems/wardrobe.js)
      const W = this.game.wardrobe;
      this.descKey = W ? W.key() : null; this.descWords = W ? W.words() : null; this.disguised = false;
    }
    if (level > this.wanted) {
      this.game.audio.star();
      this.lastSeen = { x: x ?? this.game.player.x, z: z ?? this.game.player.z };
      this.evade = 0;
    }
    this.wanted = level;
    if (level === 0) this.clear();
    else if (this.game.custody) this.game.custody.seenWanted(level);
  }

  clear() {
    this.wanted = 0;
    this.disguised = false; this.descKey = null; this.descWords = null;
    this.swatSaid = false;
    this.evade = 0;
    this.arrest = 0;
    for (const v of this.units) if (v.ai) { v.ai.mode = 'cruise'; v.siren = false; v.leaving = true; }
    for (const c of this.cops) c.leaving = true;
    this.dropPending();
  }

  // A policeman on foot who sees a man in a balaclava near him tells him
  // to take it off; still on after a few seconds, he is taken in.
  maskWatch(dt) {
    const g = this.game, pl = g.player;
    if (!pl.h.maskOn || pl.vehicle || pl.dead || g.interior) { this.maskT = 0; this.maskCop = null; return; }
    if ((this.maskScan = (this.maskScan || 0) - dt) <= 0) {
      this.maskScan = 0.4;
      let best = null, bd = 11;
      for (const c of g.peds.list) {
        if (!c.cop || c.dead || c.downed || c.inVehicle || c.rag || c.fly) continue;
        const d = dist(c.x, c.z, pl.x, pl.z);
        if (d < bd && g.grid.lineOfSight(c.x, c.z, pl.x, pl.z)) { bd = d; best = c; }
      }
      this.maskCop = best;
    }
    const c = this.maskCop;
    if (!c) { this.maskT = Math.max(0, (this.maskT || 0) - dt); return; }
    if (!(this.maskT > 0) && g.speech) g.speech.say(c, 'maskCop', { force: true });
    this.maskT = (this.maskT || 0) + dt;
    if (!g.hud.helpLocked) g.hud.help('Un policier vous ordonne de retirer la cagoule (K)');
    if (this.maskT > 6) {
      this.maskT = 0;
      g.hud.toast('Vous avez refusé d’ôter la cagoule : la police intervient.');
      this.setWanted(1, pl.x, pl.z);
    }
  }

  // A crime happened. Police nearby see it directly; otherwise a witness calls.
  crime(severity, x, z, kind = '') {
    const g = this.game;
    if (!g.player.h.maskOn) this.faceless = false;
    if (g.buskers) g.buskers.scare(x, z);
    if (g.fishing) g.fishing.scare(x, z);
    if (g.beggars) g.beggars.scare(x, z);
    if (g.chestnuts) g.chestnuts.scare(x, z);
    if (g.market) g.market.scare(x, z);
    if (g.wardens) g.wardens.scare(x, z);
    if (g.waiters) g.waiters.scare(x, z);
    if (g.parking) g.parking.scare(x, z);
    if (g.pizza) g.pizza.scare(x, z);
    if (g.cashTransit) g.cashTransit.scare(x, z);
    if (g.petanque) g.petanque.scare(x, z);
    if (g.skaters) g.skaters.scare(x, z);
    if (g.carMeet) g.carMeet.scare(x, z);
    if (kind && kind !== 'shot' || !this.lastCrime) this.lastCrime = kind;
    // (someone dropping to a suppressed shot: only the people close by notice)
    const hush = kind !== 'shot' && g.weapons.quietShotT === g.time;
    // (a fistfight in the street: a crowd gathers, nobody runs, cars drive on)
    const brawl = kind === 'assault' && g.player.weapon === 'fists';
    if (!brawl) g.traffic.panic(x, z, hush ? 10 : 35);
    if (g.pigeons) g.pigeons.scare(x, z, kind === 'shot' ? 60 : hush ? 10 : 30);
    if (kind === 'shot') {
      // Gunfire alone: panic around, a witness may call it in.
      g.peds.witness(1, x, z);
    }
    const copR = hush ? 22 : 45;
    const copSees = this.cops.some((c) => !c.dead && dist(c.x, c.z, x, z) < copR && g.grid.lineOfSight(c.x, c.z, x, z)) ||
      this.units.some((v) => !v.dead && dist(v.x, v.z, x, z) < copR + 5 && g.grid.lineOfSight(v.x, v.z, x, z));
    let target = severity;
    if (this.wanted > 0 && severity >= 2) target = Math.max(this.wanted + (severity >= 3 ? 1 : 0), severity);
    if (copSees || (this.wanted > 0 && this.seen)) {
      if (target > this.wanted) this.setWanted(target, x, z);
      else if (this.wanted > 0 && severity >= 3 && this.crimeCd <= 0) { this.crimeCd = 6; this.setWanted(Math.min(5, this.wanted + 1), x, z); }
      this.lastSeen = { x, z };
      this.evade = 0;
    } else if (kind !== 'shot') {
      g.peds.witness(target, x, z, brawl, hush ? 18 : 40);
    }
    // (a passer-by in sight films it)
    if (!hush && g.viral) g.viral.crime(kind, x, z);
    // (a camera of the city in whose field it happened, systems/cctv.js)
    if (g.cctv) g.cctv.crime(target, x, z, kind, copSees);
    // (on his file once the police know of it: systems/custody.js)
    if (g.custody && kind && !hush && (copSees || this.wanted > 0)) g.custody.note(kind);
  }

  // A witness got through to the police.
  report(severity, x, z) {
    if (severity > this.wanted) this.setWanted(severity, x, z);
    else { this.lastSeen = { x, z }; }
  }

  // staged: the car this frame, one officer a frame after it (spawnStep),
  // on the road once its crew is aboard: a car and up to four people built
  // at once made a hitch of some 10 ms at each unit sent.
  spawnUnit(staged = false) {
    const g = this.game, pl = g.player;
    const grid = g.grid;
    for (let tries = 0; tries < 25; tries++) {
      const a = rand() * Math.PI * 2, r = rand.range(75, 140);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 2) continue;
      if (g.vehicles.some((o) => dist(o.x, o.z, x, z) < 8)) continue;
      const h = Math.atan2(pl.x - x, pl.z - z);
      const swat = this.wanted >= 5 && rand() < 0.5;
      // (up to three stars, now and then a motorcycle officer: quick
      // through the traffic, alone)
      const moto = !swat && this.wanted <= 3 && rand() < 0.3 && !this.units.some((u) => u.def.moto && !u.dead && !u.removed);
      const kind = swat ? 'utilitaire' : moto ? 'motoPolice' : 'police';
      if (!fitsAt(kind, x, z, h, grid)) continue; // (before building it: a few ms each)
      const v = new Vehicle(kind, x, z, h, swat ? 0x1c2433 : null);
      v.police = true;
      v.swat = swat;
      v.siren = true;
      v.ai = new Driver(v, { mode: 'follow', cruise: 18 + this.wanted * 4 });
      v.ai.target = this.lastSeen || { x: pl.x, z: pl.z };
      v.crew = [];
      const p = { v, n: swat ? 4 : moto ? 1 : 2, x, z, swat };
      if (staged) { this.pending = p; return null; }
      while (v.crew.length < p.n) this.boardOfficer(p);
      return this.sendUnit(p);
    }
    return null;
  }

  boardOfficer(p) {
    const g = this.game, v = p.v;
    const c = new Ped(g, p.x, p.z, { cop: true, outfit: p.swat ? SWAT_OUTFIT : undefined });
    if (p.swat) { c.swat = true; c.health = 220; c.gunSound = 'rifle'; c.h.setGun('long'); }
    c.inVehicle = v;
    c.unit = v;
    c.h.root.visible = false; // (until the car sets off: then the seat shows him)
    v.crew.push(c);
  }

  sendUnit(p) {
    const g = this.game, v = p.v;
    for (const c of v.crew) g.peds.list.push(c);
    if (p.swat && !this.swatSaid) { this.swatSaid = true; g.hud.toast('Radio police : « Envoyez le groupe d’intervention ! »'); }
    v.driver = v.crew[0];
    g.addVehicle(v);
    this.units.push(v);
    return v;
  }

  // (the staged unit: one more officer, or off it goes)
  spawnStep() {
    const p = this.pending;
    if (p.v.crew.length < p.n) { this.boardOfficer(p); return; }
    this.pending = null;
    this.sendUnit(p);
  }

  dropPending() {
    if (!this.pending) return;
    for (const c of this.pending.v.crew) c.remove();
    this.pending = null;
  }

  dismount(v) {
    if (!v.crew) return;
    v.ai.mode = 'stop';
    v.dismounted = true;
    let side = 1;
    for (const c of v.crew) {
      if (c.dead) continue;
      c.inVehicle = null;
      const p = v.doorPoint(side);
      // (doors left wide open, as in every chase)
      if (v.doors) v.flingDoor(side, v.crew.indexOf(c) < 2, 3 + rand());
      side = -side;
      if (!this.game.grid.blocked(p.x, p.z)) { c.x = p.x; c.z = p.z; }
      c.state = 'chase';
      this.cops.push(c);
    }
    // From two stars a crew may bring its dog.
    const first = this.cops.find((c) => c.unit === v && !c.dead && !c.swat);
    if (first && this.wanted >= 2 && !v.boat && !this.game.interior && rand() < 0.45 && this.game.dogs) this.game.dogs.addK9(first);
    v.crew = [];
    v.driver = null;
  }

  remount(v) {
    // Cops climb back in and drive on.
    v.crew = this.cops.filter((c) => c.unit === v && !c.dead && !c.downed && dist(c.x, c.z, v.x, v.z) < 4);
    for (const c of v.crew) { c.inVehicle = v; this.cops.splice(this.cops.indexOf(c), 1); }
    if (v.crew.length && !v.dead) {
      v.driver = v.crew[0];
      // (a crime-scene car handed over to the chase has no driver AI left)
      if (v.ai) v.ai.mode = 'follow'; else v.ai = new Driver(v, { mode: 'follow', cruise: 18 });
      v.dismounted = false;
      if (v.doors) v.closeDoors();
    }
  }

  // Cop on foot.
  copUpdate(c, dt) {
    const g = this.game, pl = g.player;
    c.anim = 'walk';
    const tx = pl.x, tz = pl.z;
    const d = dist(c.x, c.z, tx, tz);
    const los = d < 60 && g.grid.lineOfSight(c.x, c.z, tx, tz);
    if (c.leaving || this.wanted === 0) {
      // Go back to the car or wander off.
      c.speed = 1.4;
      if (c.unit && !c.unit.dead && !c.unit.driver) {
        const dv = dist(c.x, c.z, c.unit.x, c.unit.z);
        c.heading = dampAngle(c.heading, c.steerFree(Math.atan2(c.unit.x - c.x, c.unit.z - c.z), true), 6, dt);
        if (dv < 3) { c.leaving = false; this.remount(c.unit); return; }
      }
      c.move(dt, true);
      return;
    }
    // Hauling a colleague shot down to cover (systems/downed.js).
    if (dragUpdate(c, dt)) return;
    // Lobbing tear gas (tearGas.js picks the thrower): an overarm throw.
    if (c.throwT > 0) {
      const t0 = c.throwT;
      c.throwT -= dt;
      c.speed = 0; c.anim = 'throwG'; c.cover = null; c.crouch = false;
      c.vs = Math.max(0, (c.vs || 0) - dt * 20); // (planted for the throw)
      if (t0 > 0.38 && c.throwT <= 0.38 && c.throwAt) { g.combat.npcThrowGas(c, c.throwAt.x, c.throwAt.z); c.throwAt = null; }
      c.shootCd = Math.max(c.shootCd || 0, 0.6);
      return;
    }
    // Back in the car when the player drives away.
    if (pl.vehicle && d > 25 && c.unit && !c.unit.dead && !c.unit.driver && dist(c.x, c.z, c.unit.x, c.unit.z) < 25) {
      c.speed = 5.5; c.anim = 'run';
      c.heading = dampAngle(c.heading, c.steerFree(Math.atan2(c.unit.x - c.x, c.unit.z - c.z), true), 8, dt);
      c.move(dt, true);
      if (dist(c.x, c.z, c.unit.x, c.unit.z) < 3) this.remount(c.unit);
      return;
    }
    // Given up: nobody shoots, the nearest one comes for the cuffs.
    const yielding = !!(pl.surrender || pl.cuffed);
    if (pl.cuffed) {
      c.cover = null; c.crouch = false;
      // (the one with him: walked to the car by systems/arrest.js)
      if (pl.cuffed.cop === c) { if (!pl.cuffed.arrest) { c.speed = 0; c.anim = 'idle'; } return; }
      c.speed = 0; c.anim = 'aim';
      c.heading = dampAngle(c.heading, Math.atan2(tx - c.x, tz - c.z), 8, dt);
      return;
    }
    // A hostage in front of him: they hold fire (the marksmen from 4 stars
    // still try), keep their distance and shout at him to let go.
    const held = !!(pl.shield && !pl.shield.ped.dead);
    if (held && los && d < 30 && g.speech && rand() < dt * 0.5) g.speech.say(c, 'copHostage', { cd: 4 });
    // One star (two against a man with no gun in his hand): the taser
    // rather than the pistol. A shout, a second's aim, the darts.
    const lethal = LETHAL(pl.weapon) && !pl.cuffs; // (cuffed, on the run: no gun in his hands)
    const taserOk = !c.swat && !yielding && !held && !pl.vehicle && !pl.dead && !pl.swim && !pl.sky && !pl.rag && !pl.getup && !g.interior &&
      (this.wanted === 1 || (this.wanted === 2 && !lethal));
    c.nearT = los && d < 9 ? (c.nearT || 0) + dt : 0;
    if (c.taserAim) {
      c.speed = 0; c.anim = 'aim'; c.cover = null; c.crouch = false;
      c.heading = dampAngle(c.heading, Math.atan2(tx - c.x, tz - c.z), 12, dt);
      if (!taserOk || !los || d > 11) { c.taserAim = 0; c.taserHold = g.time + 0.5; }
      else if (g.time >= c.taserAim) { c.taserAim = 0; c.taserCd = g.time + rand.range(6, 9); this.taserShot(c, pl, d); return; }
      else return;
    }
    if (taserOk && los && d > 2.4 && d < 9 && (pl.speed > 1.5 || c.nearT > 5) && g.time > (c.taserCd || 0)) {
      c.taserAim = g.time + rand.range(0.7, 1.1);
      c.h.setGun('taser'); c.h.gun.visible = true;
      if (g.speech) g.speech.say(c, 'copTaser', { cd: 2, force: true });
      return;
    }
    if (c.taserHold && g.time > c.taserHold) { c.taserHold = 0; c.h.setGun(c.swat ? 'long' : 'pistol'); }
    const shoot = !yielding && this.wanted >= 2 && !(this.wanted === 2 && !lethal && !pl.vehicle) && los && d < 38 && (!held || this.wanted >= 4);
    // Lost sight: comb the search zone instead of homing in on the player.
    const hunt = !this.seen && !los && this.lastSeen;
    const sp = hunt ? this.searchPoint(c) : null;
    // (a man down, or one with no gun at two stars: they come for the cuffs)
    const closeIn = yielding || (pl.rag && this.wanted <= 2) || (this.wanted === 2 && !lethal && !pl.vehicle);
    const want = hunt ? 0 : closeIn ? 1.2 : held ? 8 : this.wanted >= 2 ? (los ? (c.swat ? 14 : 9) : 1.5) : 1.2;
    const face = hunt ? Math.atan2(sp.x - c.x, sp.z - c.z) : Math.atan2(tx - c.x, tz - c.z);
    // A gunfight on foot: behind a car when one is near (duck, pop up and
    // shoot), every third one working round the side; they shout to each other.
    const fight = shoot && d > 6 && (!pl.vehicle || pl.vehicle.speed < 3);
    if (fight && !c.shouted) { c.shouted = true; if (g.speech) g.speech.say(c, 'copShout', { cd: 4 }); }
    if (!fight && c.cover) { c.cover = null; c.crouch = false; }
    // (every third one goes round first, without stopping in cover)
    const flanker = fight && c.id % 3 === 0 && !c.flanked && d > 11 && d < 34;
    if (fight) {
      const cs = flanker ? null : g.cover.aiUpdate(c, dt, tx, tz);
      if (cs === 'move' || cs === 'duck') {
        if (cs === 'duck' && rand() < dt * 0.08 && g.speech) g.speech.say(c, 'copShout', { cd: 6 });
        c.shootCd = Math.max(c.shootCd, 0.25);
        return;
      }
      if (flanker) {
        // Flanking: to a point off to the side of the player (in the open,
        // in sight of him), then in.
        if (!c.flank || g.time > c.flank.t) {
          const side = c.id % 2 ? 1 : -1, ux = (c.x - tx) / d, uz = (c.z - tz) / d;
          c.flank = { t: g.time + 4, x: 0, z: 0, ok: false };
          for (const a of [1.3, 0.9, -1.3, -0.9].map((k) => k * side)) {
            const fx = tx + (ux * Math.cos(a) - uz * Math.sin(a)) * 12, fz = tz + (ux * Math.sin(a) + uz * Math.cos(a)) * 12;
            if (!g.grid.blocked(fx, fz) && g.grid.lineOfSight(fx, fz, tx, tz)) { c.flank = { t: g.time + 4, x: fx, z: fz, ok: true }; break; }
          }
          if (!c.flank.ok) c.flanked = true;
        }
        const fx = c.flank.x, fz = c.flank.z;
        if (c.flank.ok && dist(c.x, c.z, fx, fz) < 2.5) c.flanked = true;
        if (c.flank.ok && !c.flanked) {
          c.speed = 5.2; c.anim = d < 20 ? 'aim' : 'run';
          c.heading = dampAngle(c.heading, c.steerFree(Math.atan2(fx - c.x, fz - c.z), true, 2), 8, dt);
          if (!c.move(dt, true)) c.heading = c.steerFree(c.heading + 1, true);
          if (c.anim === 'run') { c.shootCd = Math.max(c.shootCd, 0.3); return; }
        }
      } else if (cs === 'shoot') {
        c.anim = 'aim';
      }
    }
    if (fight && (c.cover || c.anim === 'aim' && c.speed > 0)) {
      // (already placed: in cover popping up, or flanking with the gun up)
    } else if (hunt) {
      c.speed = 3.2; c.anim = 'run';
      c.heading = dampAngle(c.heading, c.steerFree(face, true, 2), 6, dt);
      if (!c.move(dt, true)) c.heading = c.steerFree(c.heading + 1, true);
    } else if (c.suppT > 0.7 && !c.swat && !held && !pl.vehicle) {
      // Pinned by the player's fire in the open: down on one knee where he
      // stands, until the shots stop cracking past.
      c.speed = 0; c.anim = 'cover';
      c.heading = dampAngle(c.heading, face, 8, dt);
      c.shootCd = Math.max(c.shootCd, 0.3);
    } else if (d > want) {
      // (after someone running away on foot: flat out, not a jog)
      const runner = !pl.vehicle && pl.speed > 2.6 && !shoot && !held;
      c.speed = d > 12 ? 5.6 : runner ? 6.4 : 3.5;
      c.anim = (shoot || held) && d < 20 ? 'aim' : 'run';
      if (held && d < 14) c.speed = 1.6;
      const h = c.steerFree(face, true, 2);
      c.heading = dampAngle(c.heading, h, 8, dt);
      if (!c.move(dt, true)) c.heading = c.steerFree(c.heading + 1, true);
    } else {
      c.speed = 0;
      c.heading = dampAngle(c.heading, face, 10, dt);
      c.anim = shoot || held ? 'aim' : 'idle';
      // Pinned by the player's fire: a crouch, head down, no shot.
      if (shoot && c.suppT > 0.7 && !c.swat) { c.anim = 'cover'; c.shootCd = Math.max(c.shootCd, 0.3); }
    }
    if (shoot) {
      c.shootCd -= dt;
      if (c.shootCd <= 0) {
        c.shootCd = c.swat ? rand.range(0.25, 0.55) : rand.range(0.7, 1.4);
        c.heading = face;
        // (Jo by his side draws some of the fire)
        const jo = g.partner && g.partner.drawFire(c, d);
        if (jo) { c.heading = Math.atan2(jo.x - c.x, jo.z - c.z); g.weapons.npcShoot(c, jo, COP_ACC[this.wanted] * clamp(1.4 - dist(c.x, c.z, jo.x, jo.z) / 40, 0.3, 1.2)); } else
        g.weapons.npcShoot(c, pl, (COP_ACC[this.wanted] + (c.swat ? 0.08 : 0)) * (pl.vehicle ? 0.7 : 1) * (held ? 0.45 : 1) * clamp(1.4 - d / 40, 0.3, 1.2));
      }
    }
    // Running away on foot from one or two stars: a dive at his legs.
    if (this.wanted <= 2 && !held && !yielding && !pl.vehicle && !pl.rag && !pl.dead && !pl.getup && !pl.sky && pl.speed > 2.2 && d < 2.3 && d > 0.5 && g.time > (c.tackleCd || 0)) {
      const ux = (pl.x - c.x) / d, uz = (pl.z - c.z) / d;
      if (pl.vx * ux + pl.vz * uz > 1) { // (he is getting away from this one)
        c.tackleCd = g.time + rand.range(5, 8);
        c.fly = { vx: ux * 5.5 + pl.vx * 0.3, vz: uz * 5.5 + pl.vz * 0.3, vy: 1.1, spin: 0.4 };
        g.audio.punch();
        if (rand() < 0.75 && pl.knockDown({ x: ux * 2.6 + pl.vx * 0.5, y: 0.5, z: uz * 2.6 + pl.vz * 0.5 }, 0.8)) {
          pl.hurt(4);
          if (g.speech) g.speech.say(c, 'copShout', { cd: 2 });
        }
        return;
      }
    }
    // On the ground with a cop over him: the cuffs come quickly.
    if (pl.rag && d < 2.4 && this.wanted <= 2) { this.arrest += dt * 1.2; this.arrestBy = c; }
    // Arrest when close.
    if (d < 1.9 && !held && !pl.sky && (this.wanted <= 2 || yielding) && (!pl.vehicle || pl.vehicle.speed < 1)) {
      this.arrest += dt * (yielding ? 1.6 : 1);
      this.arrestBy = c;
    }
  }

  // A cop's taser shot at the player: from the chest, wide of a man who
  // runs, rolls or is far.
  taserShot(c, pl, d) {
    const g = this.game, fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    const o = new THREE.Vector3(c.x + fx * 0.45, (c.y || 0) + 1.35, c.z + fz * 0.45);
    const dir = new THREE.Vector3(pl.x - o.x, (pl.y || 0) + (pl.prone ? 0.25 : pl.crouch ? 0.7 : 1.05) - o.y, pl.z - o.z).normalize();
    const chance = clamp(0.88 - pl.speed * 0.05 - (pl.roll ? 0.6 : 0) - d * 0.02, 0.2, 0.88);
    if (rand() > chance) {
      dir.x += rand.range(-0.14, 0.14); dir.y += rand.range(-0.06, 0.02); dir.z += rand.range(-0.14, 0.14);
      dir.normalize();
    }
    g.taser.fire(c, o, dir, g.weapons.trace(o, dir, 10, c), 10);
    c.taserHold = g.time + 6;
  }

  updateHeli(dt) {
    const g = this.game, pl = g.player;
    this.heliCd = Math.max(0, (this.heliCd || 0) - dt);
    if (this.wanted >= 4 && !this.heli && this.heliCd <= 0) {
      const m = buildHeli();
      const spot = this.heliSpot;
      spot.intensity = 0;
      g.scene.add(m.root, m.beam);
      const a = rand() * Math.PI * 2;
      this.heli = { ...m, grp: m.root, spot, x: pl.x + Math.sin(a) * 220, z: pl.z + Math.cos(a) * 220, y: 60, vx: 0, vz: 0, yaw: a + Math.PI, health: 600, orbit: rand() < 0.5 ? 1 : -1 };
    }
    if (!this.heli) return;
    const h = this.heli;
    if (h.down) { this.heliFall(h, dt); return; }
    // Hit hard: black smoke from the engines.
    if (h.health < 320) {
      h.smokeT = (h.smokeT || 0) - dt;
      if (h.smokeT <= 0) {
        h.smokeT = h.health < 160 ? 0.08 : 0.18;
        h.root.updateMatrixWorld();
        g.effects.smoke(h.body.localToWorld(_hl.set(0, 1.3, -0.9)), h.health < 160 ? 0.12 : 0.35, 1.2);
      }
    }
    const leaving = this.wanted < 4;
    // Flying: it circles the last sighting at 35 m and 40-ish metres up,
    // accelerating and braking like a machine of two tonnes, nose down to
    // speed up, banking into the turns.
    const cx = this.lastSeen?.x ?? pl.x, cz = this.lastSeen?.z ?? pl.z;
    let tx, tz;
    if (leaving) { tx = h.x + Math.sin(h.yaw) * 400; tz = h.z + Math.cos(h.yaw) * 400; }
    else {
      const ang = Math.atan2(h.x - cx, h.z - cz) + h.orbit * 0.35;
      tx = cx + Math.sin(ang) * 35; tz = cz + Math.cos(ang) * 35;
    }
    const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz) || 1;
    const vmax = leaving ? 30 : Math.min(26, 6 + d * 0.35);
    const wx = (dx / d) * vmax - h.vx, wz = (dz / d) * vmax - h.vz;
    const wl = Math.hypot(wx, wz) || 1, acc = Math.min(wl * 1.2, 5.5);
    const ax = (wx / wl) * acc, az = (wz / wl) * acc;
    h.vx += ax * dt; h.vz += az * dt;
    h.x += h.vx * dt; h.z += h.vz * dt;
    const sp = Math.hypot(h.vx, h.vz);
    // Facing: along its path when fast, else towards the player (the light).
    const faceYaw = sp > 9 ? Math.atan2(h.vx, h.vz) : Math.atan2(pl.x - h.x, pl.z - h.z);
    h.yaw = dampAngle(h.yaw, faceYaw, 1.2, dt);
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    const aF = ax * fx + az * fz, aL = ax * fz - az * fx; // forward, and to its left
    const vF = h.vx * fx + h.vz * fz;
    h.pitch = lerp(h.pitch || 0, clamp(aF / 9.81 * 1.2 + vF * 0.006, -0.3, 0.32), Math.min(1, dt * 2));
    h.roll = lerp(h.roll || 0, clamp(-Math.atan2(aL, 9.81) * 1.1, -0.4, 0.4), Math.min(1, dt * 2));
    const alt = (leaving ? 70 : 40) + Math.sin(g.time * 0.21) * 3;
    h.y += (alt - h.y) * Math.min(1, dt * 0.6);
    h.grp.position.set(h.x, h.y + Math.sin(g.time * 0.9) * 0.25, h.z);
    h.grp.rotation.set(0, h.yaw, 0);
    h.body.rotation.set(h.pitch, 0, h.roll, 'YXZ');
    h.rotor.rotation.y += dt * 42;
    h.strobeMat.emissiveIntensity = (g.time % 1.1) < 0.07 ? 6 : 0;
    // The searchlight: on at dusk and at night, held on the player.
    const night = g.sky.night;
    h.spot.intensity = night * 220;
    h.spot.target.position.set(pl.x, 0, pl.z);
    h.grp.updateMatrixWorld();
    const lp = h.body.localToWorld(_hl.copy(h.lampPos));
    h.spot.position.copy(lp);
    const bl = _hb.set(pl.x - lp.x, -lp.y, pl.z - lp.z), bd = bl.length();
    h.beam.visible = night > 0.05;
    if (h.beam.visible) {
      h.beam.position.copy(lp);
      h.beam.quaternion.setFromUnitVectors(_hd, bl.multiplyScalar(1 / bd));
      h.beam.scale.set(1, bd, 1);
      h.beam.material.opacity = night * (0.025 + 0.04 * WEATHER.rain);
      h.beam.userData.core.material.opacity = night * (0.045 + 0.06 * WEATHER.rain);
    }
    // The beat of the blades.
    const hd = dist(h.x, h.z, pl.x, pl.z);
    g.audio.heli && g.audio.heli(clamp(1 - (Math.hypot(hd, h.y) - 30) / 280, 0, 1), sp / 30);
    if (leaving && hd > 320) {
      g.scene.remove(h.grp, h.beam); h.spot.intensity = 0;
      g.audio.heli && g.audio.heli(0, 0);
      this.heli = null;
      return;
    }
    // Marksman at 5 stars.
    if (this.wanted >= 5 && this.seen && !pl.surrender && !pl.cuffed && dist(h.x, h.z, pl.x, pl.z) < 70) {
      h.cd = (h.cd ?? 2) - dt;
      if (h.cd <= 0) {
        h.cd = rand.range(1.5, 3);
        g.weapons.npcShoot({ x: h.x, z: h.z, y: h.y, heli: true }, pl, 0.2);
      }
    }
  }

  // Bullets on the helicopter: smoke under 320, down at 0.
  heliHit(dmg, from) {
    const g = this.game, h = this.heli;
    if (!h || h.down || h.gone) return;
    h.health -= dmg;
    if (from === 'player') g.combat.hitMarker(h.health <= 0, false);
    if (h.health > 0) return;
    // Tail rotor gone: it spins round and falls.
    h.down = { t: 0, vy: 0, spin: 0.6 * h.orbit };
    g.audio.noiseBurst(0.8, 500, 0.5);
    g.effects.explosion(_hl.set(h.x, h.y, h.z).clone());
    if (from === 'player') { g.stats.kills++; this.setWanted(5, g.player.x, g.player.z); }
  }

  heliFall(h, dt) {
    const g = this.game, D = h.down;
    D.t += dt;
    D.vy -= 5 * dt;
    D.spin = Math.min(7, D.spin * (1 + dt * 1.6) + Math.sign(D.spin) * dt * 0.8);
    h.vx *= 1 - dt * 0.3; h.vz *= 1 - dt * 0.3;
    h.x += h.vx * dt; h.z += h.vz * dt; h.y += D.vy * dt;
    h.yaw += D.spin * dt;
    h.pitch = lerp(h.pitch, 0.25 + Math.sin(D.t * 3) * 0.12, dt * 2);
    h.roll = lerp(h.roll, Math.sin(D.t * 2.3) * 0.35, dt * 2);
    h.grp.position.set(h.x, h.y, h.z);
    h.grp.rotation.set(0, h.yaw, 0);
    h.body.rotation.set(h.pitch, 0, h.roll, 'YXZ');
    h.rotor.rotation.y += dt * Math.max(8, 42 - D.t * 8);
    h.spot.intensity = 0; h.beam.visible = false;
    h.smokeT = (h.smokeT || 0) - dt;
    if (h.smokeT <= 0) { h.smokeT = 0.05; h.root.updateMatrixWorld(); g.effects.smoke(h.body.localToWorld(_hl.set(0, 1.2, -1)), 0.1, 1.6); g.effects.fire && g.effects.fire(_hl.clone()); }
    const pl = g.player;
    g.audio.heli && g.audio.heli(clamp(1 - (Math.hypot(dist(h.x, h.z, pl.x, pl.z), h.y) - 30) / 280, 0, 1) * 0.8, 1);
    // Down on a roof or in the street.
    const roof = g.grid.type(h.x, h.z) === T.BUILD ? 14 : 0;
    if (h.y <= roof + 1.2 || D.t > 14) {
      const p = new THREE.Vector3(h.x, Math.max(roof, 0) + 0.8, h.z);
      g.effects.explosion(p);
      if (g.combat) g.combat.blast(p, { radius: 9, dmg: 260, from: 'player' });
      g.scene.remove(h.grp, h.beam); h.spot.intensity = 0;
      g.audio.heli && g.audio.heli(0, 0);
      h.gone = true;
      this.heli = null;
      this.heliCd = 45;
    }
  }

  // Can this cop (or car) see the player? Full range by day or when the
  // player draws attention (a car, a shot, running); at night much less,
  // except in a torch or headlight beam; sneaking (C) less again; behind a
  // cop on foot only what he hears.
  sees(o, heading, range, beam, beamRange) {
    const g = this.game, pl = g.player;
    const d = dist(o.x, o.z, pl.x, pl.z);
    // (in the fog they see no farther than anyone else)
    if (WEATHER.fog > 0 && !g.interior) range *= 1 - 0.6 * WEATHER.fog;
    if (d > range || !g.grid.lineOfSight(o.x, o.z, pl.x, pl.z)) return false;
    const loud = !!pl.vehicle || pl.speed > 5 || (g.weapons.lastShotT !== undefined && g.time - g.weapons.lastShotT < 2) || pl.punchT > 0 ||
      (d < 14 && g.weapons.quietShotT !== undefined && g.time - g.weapons.quietShotT < 2);
    if (loud) return true;
    const a = Math.abs(wrapAngle(Math.atan2(pl.x - o.x, pl.z - o.z) - heading));
    const night = clamp((g.sky.night - 0.35) / 0.5, 0, 1);
    // (a street whose lamps the player shot out is darker still)
    const dark = g.lampShots ? g.lampShots.dark : 0;
    let r = range * (1 - 0.6 * night) * (1 - 0.4 * night * dark) * (pl.sneak ? 0.6 : 1) * (pl.prone ? 0.65 : 1);
    if (night > 0 && a < beam && d < beamRange) r = Math.max(r, beamRange);
    // (his own gun light on in the dark: seen from afar, from any side)
    if (night > 0.3 && g.gunLight && g.gunLight.on && !g.interior) r = Math.max(r, range * 0.9);
    if (o.cop && a > 1.75) r = Math.min(r, pl.sneak ? 2.5 : 7);
    return d < r;
  }

  // Torches at night: a beam ahead of each cop on foot, one real light for
  // the nearest.
  updateTorches() {
    const g = this.game, pl = g.player, night = g.sky.night;
    const map = this.torches || (this.torches = new Map());
    const on = night > 0.4 && this.wanted > 0 && !g.interior;
    let best = null, bd = 40;
    for (const c of this.cops) {
      if (c.dead || c.removed || c.inVehicle || c.downed || !on) continue;
      let t = map.get(c);
      if (!t) {
        if (!TORCH_GEO) { TORCH_GEO = new THREE.CylinderGeometry(0.04, 4.2, 22, 18, 1, true); TORCH_GEO.translate(0, -11, 0); TORCH_GEO.rotateX(-Math.PI / 2); }
        t = new THREE.Mesh(TORCH_GEO, new THREE.MeshBasicMaterial({ color: 0xfff1d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
        t.frustumCulled = false; t.rotation.order = 'YXZ';
        g.scene.add(t); map.set(c, t);
      }
      const h = c.vh ?? c.heading;
      t.position.set(c.x + Math.sin(h) * 0.35 - Math.cos(h) * 0.2, 1.3, c.z + Math.cos(h) * 0.35 + Math.sin(h) * 0.2);
      t.rotation.set(0.12, h, 0);
      t.material.opacity = 0.05 * night * (1 + WEATHER.rain);
      t.visible = true;
      const d = dist(c.x, c.z, pl.x, pl.z);
      if (d < bd) { bd = d; best = { c, t }; }
    }
    for (const [c, t] of map) {
      if (!on || c.dead || c.removed || c.inVehicle || c.downed || !this.cops.includes(c)) { t.removeFromParent(); t.material.dispose(); map.delete(c); }
    }
    {
      const L = this.torchLight;
      if (best) {
        const h = best.c.vh ?? best.c.heading;
        L.position.copy(best.t.position);
        L.target.position.set(best.t.position.x + Math.sin(h) * 10, 0, best.t.position.z + Math.cos(h) * 10);
        L.intensity = 110 * night;
      } else L.intensity = 0;
    }
  }

  update(dt) {
    const g = this.game, pl = g.player;
    this.crimeCd -= dt;
    this.radioTick(dt);
    this.updateTorches();
    // Line of sight to the player.
    this.seen = false;
    // Masked when wanted, now bare-faced: they look for a balaclava, and
    // only know him when close (and then they do).
    // In other clothes than those of the description: the same.
    const disg = this.wanted > 0 && ((this.faceless && !pl.h.maskOn) || this.disguised) ? 0.3 : 1;
    if (this.wanted > 0 && !pl.hidden) {
      for (const c of this.cops) {
        if (!c.dead && this.sees(c, c.vh ?? c.heading, 45 * disg, 0.4, 32 * disg)) { this.seen = true; break; }
      }
      if (!this.seen) {
        for (const v of this.units) {
          if (!v.dead && v.driver && this.sees(v, v.heading, 55 * disg, 0.35, 45 * disg)) { this.seen = true; break; }
        }
      }
      if (!this.seen && this.heli && dist(this.heli.x, this.heli.z, pl.x, pl.z) < 75 * disg && g.grid.type(pl.x, pl.z) !== T.BUILD) this.seen = true;
      if (!this.seen && g.river && g.river.policeSees()) this.seen = true;
    }
    if (this.wanted > 0) {
      if (this.seen) {
        this.lastSeen = { x: pl.x, z: pl.z }; this.evade = 0;
        if (disg < 1) {
          if (this.disguised && g.wardrobe) {
            this.descKey = g.wardrobe.key(); this.descWords = g.wardrobe.words();
            if (!g.interior) this.radio(`Il s’est changé ! Le suspect porte maintenant : ${this.descWords}.`, 4);
          }
          this.faceless = false; this.disguised = false;
          g.hud.toast('Repéré : la police vous a reconnu !');
        }
      } else if (g.cctv && g.cctv.holds) {
        // (the surveillance centre has him on a screen: where he is, live)
        this.lastSeen = { x: pl.x, z: pl.z };
        this.evade = Math.max(0, this.evade - dt);
      } else {
        this.evade += dt * (pl.traboule > 0 ? 2.5 : 1) * (disg < 1 ? 2 : 1);
        if (this.evade > this.evadeNeeded) {
          this.setWanted(0);
          g.hud.toast('Vous avez semé la police.');
          g.events.emit('wantedLost');
        }
      }
    }
    if (this.wanted === 0) this.maskWatch(dt);
    // Spawn / manage units.
    const want = UNITS[this.wanted];
    const active = this.units.filter((v) => !v.dead && !v.plunge && !v.leaving && (v.driver || v.dismounted) && !(v.block && v.dismounted)).length;
    this.spawnCd -= dt;
    if (this.pending) this.spawnStep();
    else if (active < want && this.spawnCd <= 0) { this.spawnCd = 3.5; this.spawnUnit(true); }
    for (let i = this.units.length - 1; i >= 0; i--) {
      const v = this.units[i];
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (v.removed || ((v.leaving || v.dead || !v.driver) && d > 120 && v !== pl.vehicle)) {
        if (!v.removed) g.removeVehicle(v);
        for (const c of v.crew || []) c.remove();
        this.units.splice(i, 1);
        continue;
      }
      if (v === pl.vehicle) { this.units.splice(i, 1); v.police = false; v.ai = null; v.siren = false; continue; }
      if (!v.driver || v.dead || v.plunge) continue;
      if (v.leaving) { v.ai.mode = 'cruise'; v.ai.drive(dt, g); continue; }
      v.ai.mode = 'follow';
      v.ai.cruise = 16 + this.wanted * 4 + (v.def.moto ? 4 : 0);
      v.ai.target = this.seen ? { x: pl.x, z: pl.z } : this.searchPoint(v);
      const pv = pl.vehicle;
      // A chase: aim where the player's car will be, not where it is, and
      // from three stars, close in on its rear quarter and shove it round
      // (the PIT manoeuvre of real pursuits).
      if (this.seen && pv && !pv.isBoat && pv.speed > 4 && d < 60) {
        const lead = Math.min(1.6, d / Math.max(6, v.speed));
        let tx = pl.x + pv.vx * lead, tz = pl.z + pv.vz * lead;
        if (this.wanted >= 3 && d < 16 && !v.def.bike) {
          const fx = Math.sin(pv.heading), fz = Math.cos(pv.heading), sx = Math.cos(pv.heading), sz = -Math.sin(pv.heading);
          const side = (v.x - pl.x) * sx + (v.z - pl.z) * sz >= 0 ? 1 : -1;
          const along = (v.x - pl.x) * fx + (v.z - pl.z) * fz;
          // Level with the rear wheel: steer into it; behind: draw alongside.
          const aim = along > -pv.halfL ? -pv.halfL * 0.6 : -pv.halfL * 0.2;
          const lat = along > -pv.halfL ? pv.halfW * 0.2 : pv.halfW + 1.2;
          tx = pl.x + pv.vx * 0.35 + fx * aim + sx * lat * side;
          tz = pl.z + pv.vz * 0.35 + fz * aim + sz * lat * side;
          v.ai.cruise = Math.max(v.ai.cruise, pv.speed + 5);
        } else v.ai.cruise = Math.max(v.ai.cruise, pv.speed + 3);
        v.ai.target = { x: tx, z: tz };
      }
      // From three stars the partner leans out of the window and fires.
      const gun = v.crew && v.crew[1];
      if (gun && gun.inVehicle === v && !gun.dead) {
        const shoot = this.wanted >= 3 && this.seen && d < 38 && d > 4 && !pl.surrender && !pl.cuffed;
        gun.h.driveAim = shoot ? wrapAngle(Math.atan2(pl.x - v.x, pl.z - v.z) - v.heading) : null;
        if (shoot) {
          const gn = v.gunner || (v.gunner = { x: 0, z: 0, y: 1.3, inVehicle: v, gunSound: v.swat ? 'rifle' : 'pistol', cd: rand.range(0.8, 1.6) });
          const a = v.heading + gun.h.driveAim, r = v.halfW + 0.3;
          gn.x = v.x + Math.sin(a) * r; gn.z = v.z + Math.cos(a) * r; gn.y = (v.y || 0) + 1.3;
          gn.cd -= dt;
          if (gn.cd <= 0 && g.grid.lineOfSight(v.x, v.z, pl.x, pl.z)) {
            gn.cd = rand.range(0.45, 1.1) * (v.swat ? 0.6 : 1);
            const jolt = Math.min(1, v.speed / 25);
            g.weapons.npcShoot(gn, pl, COP_ACC[this.wanted] * (0.75 - 0.35 * jolt) * clamp(1.3 - d / 40, 0.3, 1));
          }
        }
      }
      // Close and the player is on foot or stopped: get out.
      const stuck = (v.ai.stuckCount || 0) >= 2 && d < 45;
      if ((d < 22 && (!pv || pv.speed < 2)) || (d < 8 && v.speed < 1) || (stuck && (!pv || pv.speed < 4))) this.dismount(v);
      else v.ai.drive(dt, g);
    }
    for (let i = this.cops.length - 1; i >= 0; i--) {
      const c = this.cops[i];
      if (c.removed) { this.cops.splice(i, 1); continue; }
      const d = dist(c.x, c.z, pl.x, pl.z);
      if ((c.dead && c.deadTime > 30) || (d > 110 && (c.leaving || this.wanted === 0))) { c.remove(); this.cops.splice(i, 1); }
    }
    if (!this.cops.some((c) => !c.dead && dist(c.x, c.z, pl.x, pl.z) < 2.2)) this.arrest = Math.max(0, this.arrest - dt * 2);
    // (knocked down with a cop on him: the cuffs once the body has settled)
    const floored = (pl.rag || pl.getup) && this.arrestBy && !this.arrestBy.dead && !pl.vehicle && !pl.swim && !g.interior;
    if (this.arrest > 1.6 && floored) this.arrest = 1.65;
    else if (this.arrest > 1.6 && !pl.dead && !pl.cuffed) {
      this.arrest = 0;
      // Down on the knees and cuffed (then walked to the car, arrest.js); in
      // a car, he is pulled out first.
      const by = this.arrestBy && !this.arrestBy.dead && !this.arrestBy.removed ? this.arrestBy : null;
      const pv = pl.vehicle;
      if (pv && by && !pv.isBoat && !pv.isHeli && !pv.plunge && !g.interior) {
        pl.exitVehicle(true);
        if (pv.flingDoor && !pv.def.bike && pv.doors) pv.flingDoor(1, true, 2.5);
        pl.heading = Math.atan2(by.x - pl.x, by.z - pl.z) + Math.PI;
        if (g.speech) g.speech.say(by, 'pullOut', { force: true, cd: 2 });
      }
      if (!pl.vehicle && !pl.rag && !pl.swim && by) pl.startCuffs(by);
      else g.busted();
    }
    this.updateHeli(dt);
    // Siren volume: nearest unit with siren on.
    let near = Infinity, sx, sz;
    for (const v of this.units) if (v.siren && !v.dead && v.driver) { const d = dist(v.x, v.z, pl.x, pl.z); if (d < near) { near = d; sx = v.x; sz = v.z; } }
    if (g.river) near = Math.min(near, g.river.sirenNear());
    if (pl.vehicle && pl.vehicle.siren && !pl.vehicle.dead) near = Math.min(near, 12); // (his own, from the cab)
    for (const s of [g.rescue, g.fireBrigade]) {
      const e = s && s.unit && s.unit.v;
      if (e && e.siren && e.driver) { const d = dist(e.x, e.z, pl.x, pl.z); if (d < near) { near = d; sx = e.x; sz = e.z; } }
    }
    // (a police car chasing someone else's car)
    const ts = g.trafficStop && g.trafficStop.s;
    if (ts && ts.chase && ts.v.siren && ts.v.driver && !ts.v.dead) { const d = dist(ts.v.x, ts.v.z, pl.x, pl.z); if (d < near) { near = d; sx = ts.v.x; sz = ts.v.z; } }
    if (pl.vehicle && pl.vehicle.siren && !pl.vehicle.dead) sx = undefined;
    this.sirenLevel = near < 150 ? 1 - near / 150 : 0;
    g.audio.siren(this.sirenLevel, g.time, sx, sz);
    void wrapAngle;
  }

  reset() {
    this.clear();
    const g = this.game;
    for (const v of this.units) g.removeVehicle(v);
    for (const v of this.units) for (const c of v.crew || []) c.remove();
    for (const c of this.cops) c.remove();
    this.units = []; this.cops = [];
    if (this.heli) { g.scene.remove(this.heli.grp, this.heli.beam); this.heli.spot.intensity = 0; g.audio.heli && g.audio.heli(0, 0); this.heli = null; }
  }
}

const VEH_NAMES = {
  berline: 'une berline', citadine: 'une citadine', sportive: 'une sportive', utilitaire: 'un utilitaire', depanneuse: 'une dépanneuse', benne: 'une benne à ordures', police: 'une voiture de police',
  taxi: 'un taxi', ambulance: 'une ambulance du SAMU', pompiers: 'un fourgon des pompiers', fourgon: 'un fourgon blindé', cellulaire: 'un fourgon cellulaire', bus: 'un bus TCL',
  scooter: 'un scooter', moto: 'une moto', motoPolice: 'une moto de police', velo: 'un vélo', velov: 'un Vélo’v', trottinette: 'une trottinette', skate: 'un skateboard',
};
const NO_COLOUR = new Set(['police', 'motoPolice', 'taxi', 'ambulance', 'pompiers', 'fourgon', 'cellulaire', 'bus', 'velov']);
const CRIME_NAMES = {
  murder: 'Homicide', copkill: 'Policier abattu', cop: 'Agression sur agent', assault: 'Agression', mugging: 'Vol à main armée',
  carjack: 'Vol de véhicule avec violence', shot: 'Coups de feu', vandalism: 'Bris de vitrine', outrage: 'Outrage à agent', hostage: 'Prise d’otage', kidnap: 'Enlèvement', explosive: 'Usage d’explosifs', rodeo: 'Rodéo urbain',
};
const cap = (t) => t[0].toUpperCase() + t.slice(1);

// A car's colour as a witness would say it.
function colourName(hex, fem) {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  const F = (m, f) => (fem ? f : m);
  if (l < 0.16) return F('noir', 'noire');
  if (s < 0.18) return l > 0.78 ? F('blanc', 'blanche') : F('gris', 'grise');
  if (h < 18 || h >= 340) return l < 0.3 ? 'bordeaux' : 'rouge';
  if (h < 45) return l < 0.35 ? 'marron' : s < 0.45 ? 'beige' : 'orange';
  if (h < 70) return 'jaune';
  if (h < 165) return F('vert', 'verte');
  if (h < 260) return F('bleu', 'bleue');
  return 'violet' + (fem ? 'te' : '');
}
