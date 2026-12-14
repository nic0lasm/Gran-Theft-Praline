// The electric pulse pistol, the player's and the police's: two darts
// fly out on thin wires, one high and one low; if both bite, five seconds
// of current lock every muscle. The body drops stiff, fists to the chest,
// and shakes on the ground (the active ragdoll's 'stiff' pose and small
// jolts), the gun's clicking crackle going all the while; then it comes
// round and gets up. The wires stay hooked to the body (and drop to the
// ground once it is over, or when they miss).
//
// The police use it from one star (two against a man with no gun in his
// hand, police.js): a shout, a second's aim, the shot. A man down under a
// cop's knee is cuffed. The player buys his at the Arsenal.

import * as THREE from 'three';
import { rand, dist } from '../util.js';

const SEG = 8; // segments per wire
const MAXW = 4; // pairs of wires shown at once
const CYCLE = 5; // seconds of current per shot
const HANG = 7; // seconds a spent pair lies on the ground

// The wires (warmed in render/warmup.js).
export const WIRE_MAT = new THREE.LineBasicMaterial({ color: 0x9a9488 });

export function wireMesh() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * SEG * 2 * 3), 3));
  const m = new THREE.LineSegments(geo, WIRE_MAT);
  m.frustumCulled = false;
  m.userData.noOcclude = true;
  m.userData.noBatch = true;
  return m;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export class Taser {
  constructor(game) {
    this.game = game;
    this.pairs = [];
    for (let i = 0; i < MAXW; i++) {
      const m = wireMesh();
      m.visible = false;
      game.scene.add(m);
      this.pairs.push({ m, on: false, t: 0, life: 0, from: new THREE.Vector3(), shooter: null, target: null, hi: new THREE.Vector3(), lo: new THREE.Vector3(), live: false });
    }
    this.stunned = []; // { o (ped or player), t, jolt, crackle, pair }
  }

  reset() {
    for (const P of this.pairs) { P.on = false; P.m.visible = false; P.shooter = P.target = null; }
    for (const s of this.stunned) this.release(s);
    this.stunned.length = 0;
  }

  // A shot from `shooter` (the player or a cop) at the muzzle `from`, along
  // `dir`; `hit` is what the trace met (null: nothing within range).
  fire(shooter, from, dir, hit, range) {
    const g = this.game, pl = g.player;
    const P = this.freePair();
    P.on = true; P.t = 0; P.shooter = shooter; P.target = null; P.live = false;
    P.from.copy(from);
    const end = hit ? hit.point : _a.copy(from).addScaledVector(dir, range);
    P.hi.copy(end);
    // (the darts part as they fly: the low one ~30 cm under at 4 m)
    P.lo.copy(end); P.lo.y -= Math.min(0.55, 0.08 * from.distanceTo(end));
    const dp = dist(from.x, from.z, pl.x, pl.z);
    // The pop of the cartridge's gas.
    if (dp < 40) { g.audio.noiseBurst(0.07, 1800, 0.22 * (1 - dp / 40), 0.7, 'bandpass'); g.audio.tone(2400, 0.04, 0.03 * (1 - dp / 40), 'square'); }
    const who = hit && (hit.kind === 'ped' || hit.kind === 'player') ? hit.target : null;
    if (who && !who.dead && this.stun(who, dir, shooter, P)) {
      P.target = who; P.live = true; P.life = CYCLE + 0.4;
    } else {
      // Missed (or met a wall, a car): the darts fall short and lie there.
      // (update() lets them drop to the ground)
      P.life = HANG;
      if (hit) g.effects.sparks(_b.copy(end), 0xcfe6ff, 3, 0.6, 0.4);
    }
    this.draw(P);
    return P.live;
  }

  freePair() {
    let best = this.pairs[0];
    for (const P of this.pairs) {
      if (!P.on) return P;
      if (!P.live && (best.live || P.t > best.t)) best = P;
    }
    if (best.target) this.endStun(best.target);
    return best;
  }

  // The current goes through `o`: down, stiff, shaking.
  stun(o, dir, shooter, P) {
    const g = this.game, pl = g.player;
    const l = Math.hypot(dir.x, dir.z) || 1, nx = dir.x / l, nz = dir.z / l;
    if (o === pl) {
      if (pl.vehicle || pl.swim || pl.sky || pl.dead) return false;
      if (!pl.rag && !pl.knockDown({ x: nx * 1.4, y: 0.25, z: nz * 1.4 }, 0.5)) return false;
      pl.hurt(3);
      pl.zapT = CYCLE;
      g.cam.shake = Math.max(g.cam.shake || 0, 0.25);
      if (!this.toldPlayer) { this.toldPlayer = true; g.hud.toast('Touché par un taser : cinq secondes de courant, impossible de bouger. Un agent tout près vous menotte.'); }
    } else {
      if (o.inVehicle || o.hostage) return false;
      if (o.h.carry && o.h.carry.length && o.dropBag) o.dropBag();
      // (what was in the hand drops; a knife or a gun lies on the ground)
      if (o.h.gun.visible && !o.cop && o.disarm) o.disarm();
      if (!o.rag) o.fly = { vx: nx * 1.3, vz: nz * 1.3, vy: 0.25, spin: 0.5 };
      o.ko = Math.max(o.ko || 0, CYCLE + 0.4);
      o.zapT = CYCLE;
      o.health = Math.max(1, o.health - 2);
      o.releaseActivity && o.releaseActivity();
      if (g.speech && rand() < 0.8) g.speech.say(o, 'taserHit', { cd: 1, force: true });
      if (shooter === pl) {
        g.combat.hitMarker(false, false);
        g.stats.tased = (g.stats.tased || 0) + 1;
        // An assault in the street, a cop's a serious one.
        g.police.crime(o.cop ? 3 : 1, o.x, o.z, o.cop ? 'cop' : 'assault');
        g.peds.witness(1, o.x, o.z, false, 22);
      }
    }
    this.stunned.push({ o, t: CYCLE, jolt: 0, crackle: 0, pair: P, spark: 0 });
    return true;
  }

  endStun(o) {
    for (let i = this.stunned.length - 1; i >= 0; i--) if (this.stunned[i].o === o) { this.release(this.stunned[i]); this.stunned.splice(i, 1); }
  }

  release(s) {
    const o = s.o;
    o.zapT = 0;
    if (o.rag) o.rag.stiff = false;
    if (s.pair && s.pair.target === o) { s.pair.live = false; s.pair.target = null; s.pair.life = s.pair.t + HANG; }
  }

  update(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.stunned.length - 1; i >= 0; i--) {
      const s = this.stunned[i], o = s.o, r = o.rag;
      s.t -= dt;
      o.zapT = Math.max(0, s.t);
      const gone = o.removed || (o !== pl && o.dead && !r) || (o === pl && (pl.dead || pl.cuffed || !pl.rag));
      if (s.t <= 0 || gone || (s.pair && s.pair.shooter && s.pair.shooter.dead)) {
        this.release(s); this.stunned.splice(i, 1);
        if (!gone && o !== pl && !o.dead && g.speech && rand() < 0.5) { const p = o; setTimeout(() => { if (!p.removed && !p.dead && !p.rag) g.speech.say(p, 'taserUp', { cd: 3 }); }, 2600); }
        continue;
      }
      if (!r || !r.physical) continue;
      r.stiff = true;
      // (kept awake and down while the current flows)
      r.t = Math.min(r.t, 1); r.still = 0;
      if ((s.jolt -= dt) <= 0) {
        s.jolt = rand.range(0.05, 0.1);
        const k = 5 + 4 * Math.min(1, s.t / 2);
        r.hit(Math.floor(rand() * 11), rand.range(-k, k), rand.range(2, 5), rand.range(-k, k));
      }
      const d = dist(o.x, o.z, pl.x, pl.z);
      if ((s.crackle -= dt) <= 0) {
        s.crackle = 0.06;
        if (d < 30) g.audio.noiseBurst(0.035, 3600, 0.16 * (1 - d / 30), 1.2, 'highpass');
      }
      if ((s.spark -= dt) <= 0 && s.pair && s.pair.target === o) {
        s.spark = rand.range(0.25, 0.5);
        if (d < 40) g.effects.sparks(_c.copy(s.pair.hi), 0xbfe0ff, 2, 0.5, 0.35);
      }
    }
    for (const P of this.pairs) {
      if (!P.on) continue;
      P.t += dt;
      // Hooked: the darts ride the body; the shooter's end follows the gun.
      if (P.live && P.target) {
        const o = P.target;
        if (o.rag && o.h && o.h.torso && o.h.kneeL) {
          // (one dart high in the back or chest, one in the thigh: on the
          // body as it is drawn)
          o.h.root.updateWorldMatrix(true, true);
          o.h.torso.getWorldPosition(P.hi);
          o.h.kneeL.getWorldPosition(_b); o.h.legL.getWorldPosition(P.lo);
          P.lo.lerp(_b, 0.6);
        }
        const sh = P.shooter;
        if (sh && !sh.dead && !sh.rag && !(sh === pl && pl.vehicle)) {
          // (the cartridge at the front of the gun in the hand)
          const gun = sh.h && sh.h.gun;
          if (gun && gun.visible) { gun.updateWorldMatrix(true, false); P.from.set(0, -0.21, 0.045).applyMatrix4(gun.matrixWorld); }
          // (a body not drawn yet has no hand to go by)
          if (!(gun && gun.visible) || dist(P.from.x, P.from.z, sh.x, sh.z) > 1.5) P.from.set(sh.x + Math.sin(sh.heading) * 0.45, (sh.y || 0) + 1.2, sh.z + Math.cos(sh.heading) * 0.45);
        }
        // (stretched too far: the wires snap)
        if (dist(P.from.x, P.from.z, P.hi.x, P.hi.z) > 12) this.endStun(o);
      } else {
        // Spent: the wires slump to the ground.
        P.hi.y = Math.max(0.02, P.hi.y - dt * 3); P.lo.y = Math.max(0.02, P.lo.y - dt * 3);
      }
      if (P.t > P.life) { P.on = false; P.m.visible = false; continue; }
      this.draw(P);
    }
  }

  // Two sagging wires from the muzzle to each dart.
  draw(P) {
    const a = P.m.geometry.attributes.position, arr = a.array;
    let k = 0;
    const slack = P.live ? 0.12 : 0.35;
    for (const end of [P.hi, P.lo]) {
      const len = P.from.distanceTo(end);
      for (let i = 0; i < SEG; i++) {
        for (const u of [i / SEG, (i + 1) / SEG]) {
          const sag = 4 * u * (1 - u) * slack * Math.min(1, len / 4);
          arr[k++] = P.from.x + (end.x - P.from.x) * u;
          arr[k++] = Math.max(0.015, P.from.y + (end.y - P.from.y) * u - sag);
          arr[k++] = P.from.z + (end.z - P.from.z) * u;
        }
      }
    }
    a.needsUpdate = true;
    P.m.visible = true;
  }
}
