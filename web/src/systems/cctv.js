// The city's video surveillance, as Lyon has it: some 600 cameras on the
// public way (the town's own count, 2025), watched from the Centre de
// supervision urbaine by operators who each have about twenty screens.
// Here the cameras are the real ones of OpenStreetMap that the city's
// furniture already puts up (on a wall, a lamp post or a mast of their
// own, world/streetFurniture.js), and each one is a turning dome:
//  - it looks one way at a time and sweeps round (a wall one swings to and
//    fro), a cone on the minimap once its plan is known, or while the
//    police are after him;
//  - a crime in its field: the operator may be looking at that screen (or
//    not: twenty screens) and calls the police without any witness, with
//    the pictures: his face if he was bare-faced, the plate of the car he
//    was in;
//  - wanted, under a camera: the centre may pick him up and keep him on
//    screen from camera to camera (the dome turns to follow him), giving
//    the police where he is; out of their fields, he can lose them again;
//  - his face on file (« fiché ») for a while: a camera that has him long
//    enough, a policeman close, and they know him; a car whose plate was
//    read is stopped by the next patrol or camera that reads it again;
//  - a bullet in the dome: it hangs, the glass gone, blind until the city
//    mends it; the centre sees the picture go black and looks round with
//    the other cameras;
//  - Karim, an operator on the take: wipes the pictures, cuts a quarter's
//    cameras for a while, sells the plan of the cameras.

import * as THREE from 'three';
import { WEATHER } from './weather.js';
import { makeRng, dist, clamp, wrapAngle, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xc5c7a1);

const CELL = 32;
const RANGE = 30; // (what a dome makes out, by day)
const HALF = 0.62; // (half its field)
const SWEEP = 0.21; // (rad/s a dome turns on its round)
const WALL_SWING = 1.0; // (a wall camera's swing either side of its wall's normal)
const TICK = 0.15;
const LOST_AFTER = 4; // (seconds off every screen before the centre loses him)
const FACE_T = 600; // (seconds his face stays on file)
const PLATE_T = 900; // (a plate read)
const FIX_T = 420; // (a camera shot down, before the city mends it, once he is away)
const CUT_T = 150, CUT_R = 300, CUT_CD = 480;
const PRICE = { wipe: 700, cut: 1000, plan: 400 };
const HEAD_R = 0.2;
const NOTICE = { murder: 0.95, copkill: 0.95, cop: 0.9, robbery: 0.8, hostage: 0.9, shot: 0.6, carjack: 0.75, theft: 0.5, mugging: 0.7, assault: 0.55, vandalism: 0.6 };
const CRIME_WORDS = { murder: 'Homicide', copkill: 'Policier abattu', cop: 'Agression d’un policier', robbery: 'Braquage', hostage: 'Prise d’otage', shot: 'Coups de feu', carjack: 'Vol de véhicule avec violence', theft: 'Vol de véhicule', mugging: 'Vol à l’arraché', assault: 'Rixe', vandalism: 'Dégradation' };
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _v = new THREE.Vector3();

export class Cctv {
  constructor(game) {
    this.game = game;
    this.cams = null;
    this.cells = null;
    this.watch = []; // the cameras that see him now
    this.tickT = 0;
    this.pending = [];
    this.track = false; // the centre has him on screen and follows him
    this.offT = 0;
    this.faceT = 0;
    this.plan = false;
    this.told = false;
    this.tellT = 360;
    this.cutCd = 0;
    this.broken = [];
    this.incidentAt = -99;
    this.recogT = 0;
    this.copT = 0;
    this.near = [];
    this.stats = { incidents: 0, missed: 0, tracked: 0, shot: 0 };
  }

  // ---- The cameras -------------------------------------------------------------
  ensure() {
    if (this.cams) return this.cams.length > 0;
    const F = this.game.world.furniture;
    this.cams = (F && F.cams) || [];
    this.cells = new Map();
    this.cams.forEach((c, i) => {
      c.i = i;
      // (each its own place on its round, its own way round)
      const h = Math.sin(i * 12.9898 + c.x * 0.0131 + c.z * 0.0173) * 43758.5453;
      c.ph = (h - Math.floor(h)) * Math.PI * 2;
      c.sgn = i % 3 === 0 ? -1 : 1;
      c.dead = false; c.cut = 0; c.lock = 0; c.dir = c.ry; c.seeT = 0; c.rollAt = -99; c.saw = false;
      // (where each head's dome hangs: off the shaft on its arm)
      const off = c.mount === 'mast' ? 0.472 : c.mount === 'lamp' ? 0.515 : 0.4;
      c.domes = c.heads.map((h2) => ({ x: h2.x + Math.sin(h2.ry) * off, y: c.y0 - 0.17, z: h2.z + Math.cos(h2.ry) * off, dead: false, item: h2 }));
      // (a wall camera looks out of the wall: its rays start a metre out)
      c.ex = c.x + (c.mount === 'wall' ? Math.sin(c.ry) * 1.0 : 0);
      c.ez = c.z + (c.mount === 'wall' ? Math.cos(c.ry) * 1.0 : 0);
      const k = this.key(Math.floor(c.x / CELL), Math.floor(c.z / CELL));
      const l = this.cells.get(k);
      if (l) l.push(c); else this.cells.set(k, [c]);
    });
    // A lamp post knocked over takes its camera with it.
    this.game.events.on('lampDown', (l) => { for (const c of this.around(l.x, l.z, 3)) if (c.lamp && Math.abs(c.lamp.x - l.x) < 0.2 && Math.abs(c.lamp.z - l.z) < 0.2) for (const d of c.domes) this.breakDome(c, d, null, null); });
    return this.cams.length > 0;
  }

  key(cx, cz) { return (cx + 2048) * 4096 + (cz + 2048); }

  around(x, z, r) {
    const out = [];
    if (!this.cells) return out;
    for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) {
      for (let b = Math.floor((z - r) / CELL); b <= Math.floor((z + r) / CELL); b++) {
        const l = this.cells.get(this.key(a, b));
        if (l) for (const c of l) if ((c.x - x) ** 2 + (c.z - z) ** 2 < r * r) out.push(c);
      }
    }
    return out;
  }

  blind(c) { return c.dead || c.cut > this.game.time; }

  range(c) {
    const g = this.game, night = clamp((g.sky.night - 0.35) / 0.5, 0, 1);
    return RANGE * (1 - 0.25 * night) * (1 - 0.6 * (WEATHER.fog || 0)) * (c.lock > g.time ? 1.25 : 1);
  }

  // Which way it looks now: on its round, or following him.
  aim(c, t) {
    if (c.lock > t) return c.dir;
    if (c.mount === 'wall') return c.ry + WALL_SWING * Math.sin(t * 0.25 + c.ph);
    return c.ph + t * SWEEP * c.sgn;
  }

  // Does camera c have (x, z) in its field and in sight?
  sees(c, x, z, t = this.game.time) {
    if (this.blind(c)) return false;
    const dx = x - c.x, dz = z - c.z, d2 = dx * dx + dz * dz, R = this.range(c);
    if (d2 > R * R) return false;
    if (d2 > 1.5) {
      const a = Math.atan2(dx, dz);
      // (a wall camera never sees behind its wall)
      if (c.mount === 'wall' && Math.abs(wrapAngle(a - c.ry)) > 1.65) return false;
      if (c.lock <= t && Math.abs(wrapAngle(a - this.aim(c, t))) > HALF) return false;
    }
    return this.game.grid.lineOfSight(c.ex, c.ez, x, z);
  }

  // A camera that has him and is set to follow him turns with him.
  follow(c, x, z) {
    c.lock = this.game.time + 3;
    c.dir = Math.atan2(x - c.x, z - c.z);
  }

  // Cameras that see (x, z) now.
  seeing(x, z) {
    const out = [];
    for (const c of this.around(x, z, RANGE * 1.3)) if (this.sees(c, x, z)) out.push(c);
    return out;
  }

  // ---- Save --------------------------------------------------------------------
  store() {
    const g = this.game;
    return { told: this.told, plan: this.plan, face: Math.max(0, Math.round(this.faceT - g.time)) };
  }

  load(d) {
    const g = this.game;
    this.told = !!(d && d.told);
    this.plan = !!(d && d.plan);
    this.faceT = d && d.face > 0 ? g.time + Math.min(FACE_T, +d.face) : 0;
    this.tellT = 360;
    this.reset();
  }

  // Death, arrest: what was going on stops (the file and the broken
  // cameras stay).
  reset() {
    this.pending = [];
    this.track = false;
    this.offT = 0;
    this.watch = [];
    if (this.cams) for (const c of this.cams) { c.lock = 0; c.seeT = 0; c.saw = false; }
  }

  ready() {
    const g = this.game, pl = g.player;
    return !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !(g.arrest && g.arrest.A);
  }

  get filed() { return this.faceT > this.game.time; }
  get holds() { return this.track && this.watch.length > 0; }

  // ---- Crimes --------------------------------------------------------------------
  // police.crime(): a crime at (x, z). In a camera's field, the operator may
  // be on that screen: then the police are called with the pictures.
  crime(sev, x, z, kind, copSees) {
    const g = this.game, pl = g.player, t = g.time;
    // (not before the first job for Lulu: the tutorial streets are his)
    if (g.interior || g.missions.index < 1 || !this.ensure() || sev < 1) return;
    if (t - this.incidentAt < 3 && kind === 'shot') return;
    const cams = this.seeing(x, z);
    if (!cams.length) return;
    this.incidentAt = t;
    // (twenty screens a man: he may be looking at another)
    const p = clamp((NOTICE[kind] ?? 0.5) + (this.track ? 0.3 : 0) + (cams.length > 1 ? 0.1 : 0), 0, 0.97);
    if (rnd() > p) { this.stats.missed++; return; }
    for (const c of cams) this.follow(c, x, z);
    const masked = !!pl.h.maskOn, car = pl.vehicle && !pl.vehicle.isBoat && !pl.vehicle.isHeli ? pl.vehicle : null;
    this.pending.push({ at: t + rnd.range(2, 5), sev, x, z, kind, masked, car, copSees, where: g.police.where(x, z) });
  }

  // The centre has watched the pictures through: the police, the file.
  notice(n) {
    const g = this.game, P = g.police, pl = g.player;
    this.stats.incidents++;
    if (!n.copSees && n.sev > P.wanted) {
      P.lastCrime = n.kind || P.lastCrime;
      P.report(n.sev, n.x, n.z);
      P.radio(`Ici le CSU : ${(CRIME_WORDS[n.kind] || 'Incident').toLowerCase()} en direct sur nos caméras, ${n.where}. On vous guide.`, 0);
    }
    if (P.wanted > 0) this.startTrack(true);
    if (n.car && !n.car.removed) {
      if (!(n.car.csuPlate > g.time)) g.hud.toast('Vidéoprotection : la plaque de votre véhicule a été relevée. Changez de voiture ou de plaques.');
      n.car.csuPlate = g.time + PLATE_T;
    } else if (!n.masked) {
      if (!this.filed) g.hud.toast('Vidéoprotection : le CSU a enregistré votre visage. Vous êtes fiché pour un moment (la cagoule, K, aurait évité ça).');
      this.faceT = g.time + FACE_T;
      if (P.wanted > 0) P.faceless = false;
    }
    void pl;
  }

  startTrack(quiet) {
    const g = this.game, P = g.police, pl = g.player;
    if (this.track) return;
    this.track = true;
    this.offT = 0;
    this.stats.tracked++;
    if (!quiet) P.radio(`Ici le CSU : on a le suspect sur la caméra, ${P.where(pl.x, pl.z)}. On le suit.`, 4);
    if (g.audio.radio) g.audio.radio();
  }

  // ---- Shooting the cameras --------------------------------------------------------
  // First dome along the ray within maxD: { dist, point, kind 'cctv', target }.
  rayHit(o, d, maxD) {
    const g = this.game;
    if (g.interior || !this.ensure()) return null;
    let t0 = 0, t1 = maxD;
    const lo = 2.0, hi = 7.0;
    if (Math.abs(d.y) > 1e-4) {
      const a = (lo - o.y) / d.y, b = (hi - o.y) / d.y;
      t0 = Math.max(0, Math.min(a, b)); t1 = Math.min(maxD, Math.max(a, b));
    } else if (o.y < lo || o.y > hi) return null;
    if (t1 <= t0) return null;
    let best = null, bestT = maxD;
    const seen = new Set();
    for (let t = t0; t <= t1 + CELL * 0.5; t += CELL * 0.5) {
      const tt = Math.min(t, t1);
      const cx = Math.floor((o.x + d.x * tt) / CELL), cz = Math.floor((o.z + d.z * tt) / CELL);
      for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const k = this.key(ix, iz);
        if (seen.has(k)) continue;
        seen.add(k);
        for (const c of this.cells.get(k) || []) {
          for (const dm of c.domes) {
            if (dm.dead) continue;
            const ex = dm.x - o.x, ey = dm.y - o.y, ez = dm.z - o.z;
            const tc = ex * d.x + ey * d.y + ez * d.z;
            if (tc < 0 || tc > bestT + HEAD_R) continue;
            const m2 = ex * ex + ey * ey + ez * ez - tc * tc;
            if (m2 > HEAD_R * HEAD_R) continue;
            const th = tc - Math.sqrt(HEAD_R * HEAD_R - m2);
            if (th >= 0 && th < bestT) { bestT = th; best = { c, dm }; }
          }
        }
      }
      if (tt >= t1) break;
    }
    if (!best) return null;
    return { dist: bestT, point: o.clone().addScaledVector(d, bestT), kind: 'cctv', target: best };
  }

  // A bullet in a dome (weapons.applyHit).
  shot(hit, dir, from) {
    const { c, dm } = hit.target, g = this.game, pl = g.player;
    // (the shooter on its picture as it goes, or on another's)
    const onTape = from === 'player' && !this.blind(c) && (this.sees(c, pl.x, pl.z) || this.seeing(pl.x, pl.z).some((q) => q !== c));
    this.breakDome(c, dm, hit.point, dir);
    if (from !== 'player') return;
    this.stats.shot++;
    if (!g.stats.camerasShot) g.stats.camerasShot = 0;
    g.stats.camerasShot++;
    g.police.crime(1, c.x, c.z, 'vandalism');
    // (the picture goes black: the centre looks round with the cameras
    // nearby; he is on one, or the dome had him as it went)
    if (onTape && !this.pending.some((n) => n.kind === 'vandalism')) {
      const masked = !!pl.h.maskOn;
      this.pending.push({ at: g.time + rnd.range(3, 6), sev: 1, x: pl.x, z: pl.z, kind: 'vandalism', masked, car: pl.vehicle || null, copSees: false, where: g.police.where(pl.x, pl.z) });
    } else if (!this.blackToast) { this.blackToast = true; g.hud.toast('Caméra hors service : au CSU, l’écran est noir. Personne ne vous a vu faire.'); }
  }

  breakDome(c, dm, point, dir) {
    if (dm.dead) return;
    const g = this.game;
    dm.dead = true;
    // (the housing hangs down off its arm, the smoked dome gone: each
    // head's instances are its housing, then its dome)
    const i = c.domes.indexOf(dm);
    c.parts.slice(2 * i, 2 * i + 2).forEach((e, k) => {
      if (!e.m0) { e.m0 = new THREE.Matrix4(); e.im.getMatrixAt(e.i, e.m0); }
      if (k === 0) _m.copy(e.m0).multiply(_r.makeRotationX(1.05));
      else _m.makeScale(0, 0, 0).setPosition(e.m0.elements[12], e.m0.elements[13], e.m0.elements[14]);
      e.im.setMatrixAt(e.i, _m);
      e.im.instanceMatrix.needsUpdate = true;
    });
    if (c.domes.every((q) => q.dead)) { c.dead = true; c.deadAt = g.time; c.lock = 0; this.broken.push(c); }
    const E = g.effects;
    if (!E.frag) E.initDebris();
    const dx = dir ? dir.x : 0, dz = dir ? dir.z : 0;
    for (let k = 0; k < 14; k++) E.piece(E.glassFrag, dm.x + rnd.range(-0.08, 0.08), dm.y + rnd.range(-0.05, 0.05), dm.z + rnd.range(-0.08, 0.08), dx * 0.5, dz * 0.5, 0, 0, 1.2, null, rnd.range(0.015, 0.04), 0.004);
    if (E.metalSparks) E.metalSparks(_v.set(dm.x, dm.y, dm.z), dir || _v.clone().set(0, -1, 0), 10);
    if (dist(dm.x, dm.z, g.player.x, g.player.z) < 60) { g.audio.glass(); g.audio.noiseBurst(0.12, 2400, 0.15, 0.8, 'highpass'); }
    void point;
  }

  repair(c) {
    c.dead = false;
    for (const dm of c.domes) dm.dead = false;
    for (const e of c.parts) if (e.m0) { e.im.setMatrixAt(e.i, e.m0); e.im.instanceMatrix.needsUpdate = true; }
  }

  // A blast takes out the domes round it.
  blast(x, z, r) {
    if (!this.ensure()) return;
    for (const c of this.around(x, z, r)) for (const dm of c.domes) if (!dm.dead && dist(dm.x, dm.z, x, z) < r * 0.8) this.breakDome(c, dm, null, _v.set(dm.x - x, 0.3, dm.z - z).normalize().clone());
  }

  // ---- The game's tick ---------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player, P = g.police, t = g.time;
    if (!this.told) {
      if (g.missions.index >= 1 && this.ready() && (this.tellT -= dt) <= 0) this.tell();
    }
    if (this.pending.length) {
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const n = this.pending[i];
        if (n.at > t) continue;
        this.pending.splice(i, 1);
        if (!pl.dead) this.notice(n);
      }
    }
    if (this.cutCd > 0) this.cutCd -= dt;
    if (g.interior || g.missions.index < 1 || !this.ensure()) { this.watch = []; this.track = false; return; }
    // (cameras shot down come back once he is away and the time is up)
    if (this.broken.length && (this.fixT = (this.fixT || 0) - dt) <= 0) {
      this.fixT = 3;
      for (let i = this.broken.length - 1; i >= 0; i--) {
        const c = this.broken[i];
        if (t - c.deadAt > FIX_T && dist(c.x, c.z, pl.x, pl.z) > 180) { this.repair(c); this.broken.splice(i, 1); }
      }
    }
    if ((this.tickT -= dt) > 0) return;
    const step = TICK - this.tickT;
    this.tickT = TICK;
    const o = pl.vehicle || pl;
    this.near = this.around(o.x, o.z, RANGE * 1.3);
    const watch = [];
    if (!pl.dead && !pl.hidden) for (const c of this.near) if (this.sees(c, o.x, o.z)) watch.push(c);
    for (const c of this.near) if (!watch.includes(c)) { c.seeT = 0; c.saw = false; }
    this.watch = watch;
    const bare = !pl.h.maskOn && !pl.vehicle;
    if (P.wanted > 0) {
      // Each camera that gets him: the operator on it may pick him up.
      for (const c of watch) {
        c.seeT += step;
        if (this.track) { this.follow(c, o.x, o.z); continue; }
        if (c.saw) continue;
        c.saw = true;
        const pk = (P.faceless && !pl.h.maskOn) || P.disguised ? 0.3 : 0.55;
        if (rnd() < pk) { this.follow(c, o.x, o.z); this.startTrack(false); }
      }
      if (this.track) {
        if (watch.length) this.offT = 0;
        else if ((this.offT += step) > LOST_AFTER) {
          this.track = false;
          P.radio(`Ici le CSU : on l’a perdu, ${P.where(o.x, o.z)}. Plus rien sur nos écrans.`, 4);
        }
      }
    } else {
      if (this.track) this.track = false;
      // On file: the face on a screen long enough, an operator who knows it.
      const car = pl.vehicle && pl.vehicle.csuPlate > t ? pl.vehicle : null;
      if ((this.filed && bare) || car) {
        for (const c of watch) {
          c.seeT += step;
          if (c.seeT < (car ? 1.5 : 3) || t - c.rollAt < 120) continue;
          c.rollAt = t;
          if (rnd() < (car ? 0.4 : 0.3)) {
            this.follow(c, o.x, o.z);
            P.lastCrime = car ? 'theft' : P.lastCrime;
            P.setWanted(1, o.x, o.z);
            this.startTrack(true);
            P.radio(car ? `Ici le CSU : lecture de plaque, le véhicule signalé passe ${P.where(o.x, o.z)}.` : `Ici le CSU : l’individu fiché est sur nos caméras, ${P.where(o.x, o.z)}.`, 0);
            g.hud.toast(car ? 'Une caméra a lu la plaque de votre voiture : elle est signalée.' : 'Une caméra du CSU vous a reconnu : la police arrive.');
            break;
          }
        }
      }
      if ((this.recogT -= step) <= 0) { this.recogT = 0.5; if ((this.filed && bare) || car) this.recognise(car); }
    }
    this.hud();
  }

  // On file, a policeman close (or a patrol car behind a signalled car)
  // knows him.
  recognise(car) {
    const g = this.game, pl = g.player, P = g.police;
    if (this.copT > g.time) return;
    if (car) {
      for (const v of P.units) {
        if (v.dead || !v.driver || v.leaving) continue;
        const d = dist(v.x, v.z, car.x, car.z);
        if (d > 35 || !g.grid.lineOfSight(v.x, v.z, car.x, car.z)) continue;
        this.copT = g.time + 8;
        P.lastCrime = 'theft';
        P.setWanted(1, car.x, car.z);
        P.radio(`Véhicule signalé par la vidéoprotection, ${P.where(car.x, car.z)}. On l’intercepte.`, 0);
        return;
      }
    }
    if (pl.vehicle) return;
    for (const c of P.cops) {
      if (c.dead || c.inVehicle || c.rag || c.removed) continue;
      const dx = pl.x - c.x, dz = pl.z - c.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const d = Math.hypot(dx, dz);
      if (d > 9 || d < 0.5) continue;
      const h = c.vh ?? c.heading;
      if ((Math.sin(h) * dx + Math.cos(h) * dz) / d < 0.4) continue;
      if (!g.grid.lineOfSight(c.x, c.z, pl.x, pl.z)) continue;
      this.copT = g.time + 8;
      if (g.speech) g.speech.say(c, 'copCsu', { force: true });
      P.setWanted(1, pl.x, pl.z);
      return;
    }
  }

  // ---- Karim ------------------------------------------------------------------
  tell() {
    const g = this.game;
    this.told = true;
    g.phone.text('Karim (CSU)', 'Salut. Karim, je bosse au CSU, le centre de vidéoprotection de la Ville : six cents caméras, vingt écrans par opérateur, et un salaire de misère. Lulu m’a parlé de toi. Fais gaffe aux dômes sur les mâts et les lampadaires : on voit tout, on note les visages et les plaques. Mais je peux effacer des images, couper un quartier, ou te vendre le plan des caméras. Appelle-moi.');
  }

  phoneCall(phone, say) {
    const g = this.game, P = g.police;
    const file = this.filed ? `fiché encore ${Math.ceil((this.faceT - g.time) / 60)} min` : 'pas fiché';
    const cars = g.vehicles.filter((v) => v.csuPlate > g.time && !v.removed && !v.dead).length;
    say(P.wanted > 0 ? (this.track ? 'T’es sur mes écrans, là, en direct. Je peux pas te sortir de là, sauf à tout couper.' : 'Ils te cherchent. Si tu passes sous un dôme, un collègue te ramasse.') : 'Ici Karim. Parle pas trop, la ligne du CSU est enregistrée. Enfin, moi je l’efface.');
    phone.row('Effacer mes images', `Visage : ${file} · ${cars ? `${cars} plaque${cars > 1 ? 's' : ''} relevée${cars > 1 ? 's' : ''}` : 'aucune plaque'}`, formatMoney(PRICE.wipe), () => this.buy('wipe'));
    phone.row('Couper les caméras du quartier', this.cutCd > 0 ? `Pas tout de suite : ${Math.ceil(this.cutCd / 60)} min, sinon on me grille` : `${CUT_R} m autour de vous, ${Math.round(CUT_T / 60 * 10) / 10} min`, formatMoney(PRICE.cut), () => this.buy('cut'));
    if (!this.plan) phone.row('Le plan des caméras', 'Toutes les caméras et leur champ sur la minicarte', formatMoney(PRICE.plan), () => this.buy('plan'));
    else phone.row('Le plan des caméras', 'Déjà sur votre minicarte', '✓', () => {});
    // (skimmers to sell, cloned cards to buy back: atmRaid.js)
    if (g.atmRaid && g.atmRaid.told) g.atmRaid.karimRows(phone);
  }

  buy(what) {
    const g = this.game, P = g.police, pl = g.player;
    const price = PRICE[what];
    const no = (t) => { g.audio.fail(); g.hud.toast(`Karim : « ${t} »`); };
    if (what === 'wipe') {
      const cars = g.vehicles.filter((v) => v.csuPlate > g.time);
      if (!this.filed && !cars.length) return no('T’as rien chez nous. Garde ton argent.');
      if (P.wanted > 0) return no('Pas pendant que la salle entière te regarde. Rappelle quand c’est calme.');
    }
    if (what === 'cut' && this.cutCd > 0) return no('Deux pannes de suite dans le même quart d’heure, on me vire. Attends un peu.');
    if (what === 'plan' && this.plan) return;
    if (g.money < price) return no('Reviens avec du liquide.');
    g.addMoney(-price);
    g.audio.pass();
    if (what === 'wipe') {
      this.faceT = 0;
      for (const v of g.vehicles) v.csuPlate = 0;
      g.hud.toast('Karim : « C’est fait. Plus de visage, plus de plaque. Une panne de disque, ça arrive. »');
    } else if (what === 'cut') {
      this.ensure();
      let n = 0;
      for (const c of this.around(pl.x, pl.z, CUT_R)) { c.cut = g.time + CUT_T; c.lock = 0; n++; }
      this.cutCd = CUT_CD;
      if (this.track) { this.track = false; if (P.wanted > 0) P.radio('Ici le CSU : on a perdu les images du secteur, panne réseau !', 0); }
      g.hud.toast(`Karim : « ${n} caméras en panne pendant deux minutes et demie. Bouge. »`);
    } else {
      this.plan = true;
      g.hud.toast('Karim : « Je t’envoie le plan. Les dômes, leur champ, tout est sur ta carte. »');
    }
    g.phone.close();
  }

  // ---- HUD ----------------------------------------------------------------------
  // The pill under the stars: filmed (REC), followed by the centre, on file.
  hud() {
    const g = this.game, pl = g.player, P = g.police;
    const show = this.watch.length > 0 && (P.wanted > 0 || this.filed || pl.h.maskOn || this.plan || (pl.weapon && pl.weapon !== 'fists' && pl.h.gun.visible) || (pl.vehicle && pl.vehicle.csuPlate > g.time));
    let mode = null, text = '';
    if (show) {
      mode = this.track ? 'track' : 'rec'; text = this.track ? 'Le CSU vous suit' : 'Caméra';
      if (!this.recHint && this.told) { this.recHint = true; g.hud.toast('● Une caméra de la Ville vous a dans son champ : sortez-en, cagoulez-vous (K) ou visez le dôme.'); }
    }
    else if (this.filed && P.wanted === 0) { mode = 'file'; text = `Fiché · ${Math.ceil((this.faceT - g.time) / 60)} min`; }
    if (!this.el) {
      if (!mode) return;
      const el = document.createElement('div');
      el.id = 'cctv';
      el.innerHTML = '<i></i><span></span>';
      const stars = document.getElementById('stars');
      if (stars && stars.parentNode) stars.parentNode.insertBefore(el, stars.nextSibling); else document.getElementById('hud').appendChild(el);
      this.el = el; this.txt = el.querySelector('span');
    }
    const cls = mode || 'off';
    if (this.el.className !== cls) this.el.className = cls;
    if (this.txt.textContent !== text) this.txt.textContent = text;
  }

  // ---- Minimap -------------------------------------------------------------------
  // The cameras' fields: all of them once he has the plan, those round him
  // while the police are after him.
  drawMinimap(ctx, P, zoom, dot) {
    const g = this.game, pl = g.player;
    if (!this.cams || g.interior) return;
    if (!this.plan && g.police.wanted === 0) return;
    const t = g.time, o = pl.vehicle || pl;
    const list = this.plan ? this.around(o.x, o.z, 160) : this.near;
    for (const c of list) {
      if (this.blind(c)) { dot(c.x, c.z, 1.8, '#7a7f88', null); continue; }
      const R = this.range(c), a = this.aim(c, t), [cx, cz] = P(c.x, c.z);
      const hot = this.watch.includes(c);
      ctx.fillStyle = hot ? 'rgba(255,50,50,0.42)' : 'rgba(150,215,255,0.26)';
      ctx.strokeStyle = hot ? 'rgba(255,90,90,0.85)' : 'rgba(170,225,255,0.55)';
      ctx.lineWidth = 1.2 * zoom;
      ctx.beginPath(); ctx.moveTo(cx, cz);
      for (let k = -4; k <= 4; k++) { const b = a + (k / 4) * HALF, [qx, qz] = P(c.x + Math.sin(b) * R, c.z + Math.cos(b) * R); ctx.lineTo(qx, qz); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      dot(c.x, c.z, 1.8, hot ? '#ff4040' : '#dfe6ff', null);
    }
  }
}
