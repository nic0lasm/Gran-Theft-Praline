// Pétanque on the squares: on a fine afternoon, four players (two teams of
// two, three boules each) set up on the gravel of a square near the player
// and play ends to 13. The jack is thrown 6 to 9 m, each one crouches in
// the circle and lobs the boule underarm: it lands and rolls on the gravel,
// knocks the others (a clack of steel), or flies straight onto a boule to
// shoot it away. The team that does not hold the point plays; when all
// are thrown, the closest boules score, measured on a knee when it is
// tight, then they gather the boules and play back the other way. Walking
// through the game kicks the boules (they say so), standing in the line
// holds the throw, a shot or a crime nearby sends them running.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';
import { WEATHER } from './weather.js';
import { ARC_MAT } from './combat.js';

const R = 0.037, RJ = 0.016, G = 9.81;
const ROLL = 2.0; // rolling deceleration on gravel (m/s²)
const M = 0.7, MJ = 0.018; // masses (kg)
const JACK_ROLL = 2.5; // (the light wooden jack stops sooner)
const RELEASE = 0.5, THROW_T = 1.35;
const LEN = 9; // the circle at one end, the other end 9 m on
const BALL_GEO = new THREE.SphereGeometry(R, 16, 12);
const JACK_GEO = new THREE.SphereGeometry(RJ, 10, 8);
export const BOULE_MATS = [
  new THREE.MeshStandardMaterial({ color: 0xa4a8ad, metalness: 0.95, roughness: 0.28 }),
  new THREE.MeshStandardMaterial({ color: 0x55585c, metalness: 0.9, roughness: 0.42 }),
];
export const JACK_MAT = new THREE.MeshStandardMaterial({ color: 0xd8a032, roughness: 0.55 });
const _ax = new THREE.Vector3();
// The circle drawn in the gravel, and the player's aim (where it lands,
// where it should stop).
export const RING_MAT = new THREE.MeshBasicMaterial({ color: 0x3a2418, transparent: true, opacity: 0.55, depthWrite: false });
const RING_GEO = new THREE.RingGeometry(0.235, 0.26, 28).rotateX(-Math.PI / 2);
const AIM_GEO = new THREE.RingGeometry(0.12, 0.16, 20).rotateX(-Math.PI / 2);
const DOT_GEO = new THREE.CircleGeometry(0.06, 12).rotateX(-Math.PI / 2);
const TARGET = 13, TARGET_HUMAN = 7, STAKE = 20;

function walkTo(p, x, z, dt, near, speed = 1.3) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; return true; }
  p.speed = speed;
  const want = Math.atan2(x - p.x, z - p.z);
  if (d < 3 && p.game.grid.clearPath(p.x, p.z, x, z, 0.25)) {
    p.heading = dampAngle(p.heading, want, 8, dt);
    const k = Math.min(1, speed * dt / d);
    p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.moved = true;
    return false;
  }
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// A player follows the orders the game gives him: go there, face that,
// strike that pose.
function playerBrain(p, dt) {
  const P = p.pet;
  if (!walkTo(p, P.tx, P.tz, dt, 0.22, P.fast ? 1.8 : 1.25)) { p.anim = 'walk'; P.there = false; return; }
  P.there = true; p.speed = 0;
  p.heading = dampAngle(p.heading, Math.atan2(P.fx - p.x, P.fz - p.z), 7, dt);
  p.anim = P.anim || 'idle';
}

function nearAny(list, x, z, r) {
  if (!list) return false;
  for (const o of list) if (Math.abs(o.x - x) < r && Math.abs(o.z - z) < r) return true;
  return false;
}

export class Petanque {
  constructor(game) {
    this.game = game;
    this.G = null;
    this.cd = rand.range(15, 30);
    this.lastPl = null;
  }

  // Fine, mild, daytime: when people play.
  season() {
    const g = this.game, h = g.sky.time;
    if (h < 9.5 || h > 19.5 || WEATHER.rain > 0.12) return false;
    return !g.breath || g.breath.temperature() >= 3;
  }

  // A strip of open square 14.5 x 5 m, clear of trees, lamps and benches,
  // out of sight.
  findPitch() {
    const g = this.game, pl = g.player, grid = g.grid, W = g.world;
    for (let k = 0; k < 50; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(22, 65);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.PLAZA) continue;
      const h = rand() * Math.PI * 2, ux = Math.sin(h), uz = Math.cos(h), wx = uz, wz = -ux;
      let ok = true;
      for (let s = -2.5; s <= LEN + 2.5 && ok; s += 1) {
        for (let l = -2.5; l <= 2.5; l += 1.25) {
          const cx = x + ux * s + wx * l, cz = z + uz * s + wz * l;
          if (grid.type(cx, cz) !== T.PLAZA || grid.distB(cx, cz) < 2) { ok = false; break; }
        }
      }
      if (!ok) continue;
      for (let s = -2; s <= LEN + 2 && ok; s += 2) {
        const cx = x + ux * s, cz = z + uz * s;
        if (nearAny(W.trees, cx, cz, 3) || nearAny(W.lamps, cx, cz, 2.6) || nearAny(W.benches, cx, cz, 3)) ok = false;
      }
      if (!ok) continue;
      const mx = x + ux * LEN / 2, mz = z + uz * LEN / 2;
      if (g.traffic.inView({ x: mx, z: mz }, dist(mx, mz, g.camera.position.x, g.camera.position.z))) continue;
      return { x, z, ux, uz, wx, wz };
    }
    return null;
  }

  start() {
    const g = this.game, S = this.findPitch();
    if (!S) return false;
    const balls = [];
    for (let t = 0; t < 2; t++) for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(BALL_GEO, BOULE_MATS[t]);
      m.visible = false; m.rotation.set(rand() * 6, rand() * 6, 0);
      g.scene.add(m);
      balls.push({ m, team: t, owner: (i / 3) | 0, r: R, mass: M, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, air: false, live: false, out: false, landV: 0, hitR: 0 });
    }
    const ring = new THREE.Mesh(RING_GEO, RING_MAT), aim = new THREE.Mesh(AIM_GEO, ARC_MAT), dot = new THREE.Mesh(DOT_GEO, ARC_MAT);
    ring.renderOrder = aim.renderOrder = dot.renderOrder = 2;
    aim.visible = dot.visible = false;
    g.scene.add(ring, aim, dot);
    const jm = new THREE.Mesh(JACK_GEO, JACK_MAT);
    jm.visible = false; g.scene.add(jm);
    const jack = { m: jm, team: -1, r: RJ, mass: MJ, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, air: false, live: false, out: false, landV: 0, hitR: 0 };
    const Gm = {
      S, balls, jack, players: [], score: [0, 0], end: 0, side: 0, phase: 'setup', T: 0,
      thrower: null, shot: null, jackTeam: rand.int(0, 1), turn: 0, fled: false, over: false,
      cx: 0, cz: 0, ux: 0, uz: 0, specT: 3, kickT: 0, lineT: 0, holder: -1,
      ring, aim, dot, human: null, target: TARGET,
    };
    this.G = Gm;
    this.place(Gm);
    for (let i = 0; i < 4; i++) {
      const o = { ...randomOutfit(), handbag: null, shopping: null, bag: null };
      if (rand() < 0.8) { o.female = false; o.hairStyle = rand.pick(['short', 'bald', 'buzz', 'short']); o.lipstick = null; if (o.bottom === undefined) o.bottom = 0x2a2a30; }
      if (rand() < 0.35) o.hat = rand.pick([0xe8e4d8, 0x2a2e3a, 0x6a5a40]);
      const s = this.slot(Gm, i);
      const p = new Ped(g, s.x, s.z, { outfit: o, persistent: true, name: 'Joueur de pétanque' });
      p.heading = Math.atan2(Gm.ux, Gm.uz);
      p.pet = { G: Gm, i, team: i & 1, left: 3, skill: rand.range(0.55, 1), tx: s.x, tz: s.z, fx: s.x + Gm.ux, fz: s.z + Gm.uz, anim: 'idle', there: true, fast: false, h0: p.health };
      p.brain = playerBrain;
      // (the boule or the jack in the hand: shown during the throw)
      const hm = new THREE.Mesh(BALL_GEO, BOULE_MATS[i & 1]);
      hm.position.set(0, -0.33, 0.02);
      p.h.elbowR.add(hm); p.h.cupMesh = hm; hm.visible = false;
      if (p.h.avatar) p.h.avatar.hold(true);
      g.peds.list.push(p);
      Gm.players.push(p);
    }
    Gm.phase = 'jack'; Gm.T = -rand.range(2, 4);
    Gm.thrower = Gm.players[Gm.jackTeam];
    return true;
  }

  // The circle for this end, at one end of the strip or the other.
  place(Gm) {
    const S = Gm.S, f = Gm.side ? LEN : 0, sg = Gm.side ? -1 : 1, j = rand.range(-0.4, 0.4);
    Gm.cx = S.x + S.ux * f + S.wx * j; Gm.cz = S.z + S.uz * f + S.wz * j;
    Gm.ux = S.ux * sg; Gm.uz = S.uz * sg;
    if (Gm.ring) Gm.ring.position.set(Gm.cx, 0.012, Gm.cz);
  }

  // Where player i waits: behind the circle, a little to the side.
  slot(Gm, i) {
    // (wider apart with the player in, off his camera's line)
    const wide = Gm.human ? 1.5 : 1;
    const back = i < 2 ? 1.5 : 2.4, lat = (i & 1 ? 1 : -1) * (i < 2 ? 0.9 : 1.6) * wide;
    const wx = Gm.uz, wz = -Gm.ux;
    return { x: Gm.cx - Gm.ux * back + wx * lat, z: Gm.cz - Gm.uz * back + wz * lat };
  }

  remove() {
    const g = this.game, Gm = this.G;
    if (!Gm) return;
    for (const b of Gm.balls) g.scene.remove(b.m);
    g.scene.remove(Gm.jack.m, Gm.ring, Gm.aim, Gm.dot);
    this.unhuman();
    for (const p of Gm.players) {
      if (p === g.player) continue;
      if (p.h.cupMesh) { p.h.cupMesh.removeFromParent(); p.h.cupMesh = null; }
      if (p.brain === playerBrain && !p.removed) { p.remove(); const i = g.peds.list.indexOf(p); if (i >= 0) g.peds.list.splice(i, 1); }
    }
    this.G = null;
  }

  reset() { this.remove(); this.cd = rand.range(15, 30); }

  // Shots or a crime near: they drop everything and run.
  scare(x, z) { const Gm = this.G; if (Gm && !Gm.fled && dist(Gm.cx, Gm.cz, x, z) < 45) this.scatter(); }

  scatter() {
    const g = this.game, Gm = this.G, pl = g.player;
    Gm.fled = true;
    this.unhuman();
    for (const p of Gm.players) {
      if (p === pl) continue;
      if (p.h.cupMesh) p.h.cupMesh.visible = false;
      if (p.brain !== playerBrain || p.dead) continue;
      p.brain = null; p.persistent = false; p.pet = null;
      p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(8, 12);
    }
    const p0 = Gm.players.find((p) => p !== pl && !p.dead && !p.removed);
    if (p0 && g.speech) this.say(p0, 'petanqueRun', { force: true });
  }

  // Leaving at the end of the game or of the afternoon: the boules in the
  // bags, a wander off.
  breakUp() {
    const Gm = this.G, pl = this.game.player;
    for (const b of Gm.balls) b.m.visible = false;
    Gm.jack.m.visible = false; Gm.ring.visible = false;
    this.unhuman();
    for (const p of Gm.players) {
      if (p === pl) continue;
      if (p.h.cupMesh) p.h.cupMesh.visible = false;
      if (p.brain !== playerBrain || p.dead) continue;
      p.brain = null; p.persistent = false; p.pet = null;
      p.state = 'wander'; p.timer = rand.range(2, 5);
    }
    Gm.fled = true;
  }

  update(dt) {
    const g = this.game, pl = g.player, Gm = this.G;
    if (!Gm) {
      if ((this.cd -= dt) <= 0) {
        this.cd = rand.range(10, 20);
        if (!g.interior && g.police.wanted === 0 && this.season() && !this.start()) this.cd = rand.range(5, 10);
      }
      return;
    }
    const d = dist(Gm.cx, Gm.cz, pl.x, pl.z);
    if (Gm.fled) {
      let far = d > 120 || (Gm.fledT = (Gm.fledT || 0) + dt) > 60;
      if (!far) { far = true; for (const p of Gm.players) if (!p.removed && dist(p.x, p.z, pl.x, pl.z) < 90) { far = false; break; } }
      if (far || d > 170) { this.remove(); this.cd = rand.range(90, 200); }
      else this.physics(dt);
      return;
    }
    if (d > 170) { this.remove(); this.cd = rand.range(40, 90); return; }
    // Hurt, knocked over, aimed at, a shot near: the game is off.
    for (const p of Gm.players) {
      if (p === pl) continue;
      if (p.removed || p.dead || p.rag || p.fly || p.brain !== playerBrain || p.state === 'hands' || p.health < p.pet.h0 - 1) { this.scatter(); return; }
    }
    if (g.weapons.lastShotT !== undefined && g.time - g.weapons.lastShotT < 0.3 && d < 45) { this.scatter(); return; }
    if (g.police.wanted > 0 && d < 30) { this.scatter(); return; }
    this.physics(dt);
    if (Gm.human) {
      // Walked off, drove off, down: the game is forfeit.
      if (pl.dead || pl.vehicle || d > 22) { this.say(Gm.players[0], 'petanqueQuit', { force: true }); this.unhuman(true); return; }
    } else {
      this.kicks(dt);
      this.offer(d);
    }
    this.watchers(dt);
    this.play(dt);
    if (g.speech && (Gm.lineT -= dt) < 0) Gm.lineT = 0;
  }

  // --- The boules: flight, landing, rolling, knocks.
  physics(dt) {
    const g = this.game, Gm = this.G, B = Gm.balls;
    this.step(Gm.jack, dt);
    for (let i = 0; i < B.length; i++) if (B[i].live) this.step(B[i], dt);
    // Knocks between rolling boules (and the jack): elastic, steel on steel.
    const n = B.length;
    for (let i = -1; i < n; i++) {
      const a = i < 0 ? Gm.jack : B[i];
      if (!a.live || a.air) continue;
      for (let j = i + 1; j < n; j++) {
        const b = B[j];
        if (!b.live || b.air) continue;
        const dx = b.x - a.x, dz = b.z - a.z, rr = a.r + b.r, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        // (pushed apart in any case, the speeds only when closing)
        const ov = (rr - d) / 2;
        a.x -= nx * ov; a.z -= nz * ov; b.x += nx * ov; b.z += nz * ov;
        if (rel <= 0) continue;
        const e = a.team < 0 ? 0.55 : 0.8, J = (1 + e) * rel / (1 / a.mass + 1 / b.mass);
        a.vx -= J / a.mass * nx; a.vz -= J / a.mass * nz;
        b.vx += J / b.mass * nx; b.vz += J / b.mass * nz;
        if (rel > 0.15) this.clack((a.x + b.x) / 2, (a.z + b.z) / 2, Math.min(1, rel / 3), a.team < 0);
      }
    }
  }

  step(b, dt) {
    if (!b.live) return;
    const g = this.game, Gm = this.G;
    if (b.air) {
      b.vy -= G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.y <= b.r) {
        b.y = b.r; b.air = false;
        // Straight onto a boule: a shot (the target takes the blow).
        const B = Gm.balls;
        let hit = null;
        for (let i = 0; i < B.length; i++) {
          const o = B[i];
          if (o === b || !o.live || o.air) continue;
          if (dist(o.x, o.z, b.x, b.z) < b.r + o.r + 0.012) { hit = o; break; }
        }
        if (!hit && b !== Gm.jack && Gm.jack.live && !Gm.jack.air && dist(Gm.jack.x, Gm.jack.z, b.x, b.z) < b.r + RJ + 0.01) hit = Gm.jack;
        if (hit) {
          const k = hit.team < 0 ? 0.25 : 0.92;
          hit.vx = b.vx * k * (b.mass / M) + rand.range(-0.3, 0.3); hit.vz = b.vz * k * (b.mass / M) + rand.range(-0.3, 0.3);
          if (hit.team < 0) { hit.vx *= 6; hit.vz *= 6; }
          // (a carreau when the shooter's boule stays on the spot)
          const keep = rand.range(0.03, 0.32);
          b.vx *= keep; b.vz *= keep;
          b.landV = 0;
          this.clack(b.x, b.z, 1, false);
          b.hit = true; b.carreau = keep < 0.1 && hit.team >= 0;
        } else {
          // (gravel: the boule digs in, the roll carries on)
          b.hit = false;
          const s = Math.hypot(b.vx, b.vz), k = s > 0.01 ? b.landV / s : 0;
          b.vx *= k; b.vz *= k;
          this.thud(b.x, b.z);
        }
        b.vy = 0;
      }
    } else {
      const s = Math.hypot(b.vx, b.vz);
      if (s < 0.004) { b.vx = b.vz = 0; }
      else {
        const ns = Math.max(0, s - ROLL * (b.team < 0 ? JACK_ROLL : 1) * dt), k = ns / s;
        b.vx *= k; b.vz *= k;
        const nx = b.x + b.vx * dt, nz = b.z + b.vz * dt;
        const t = g.grid.type(nx, nz);
        if (t === T.BUILD || t === T.OBST || t === T.WATER) { b.vx = -b.vx * 0.3; b.vz = -b.vz * 0.3; }
        else {
          b.x = nx; b.z = nz;
          // (rolling: turning about the axis across its way)
          _ax.set(b.vz, 0, -b.vx).normalize();
          b.m.rotateOnWorldAxis(_ax, ns * dt / b.r);
        }
      }
    }
    // Out of the strip: a dead boule (or a dead jack).
    if (!b.out) {
      const S = Gm.S, rx = b.x - S.x, rz = b.z - S.z, along = rx * S.ux + rz * S.uz, lat = rx * S.wx + rz * S.wz;
      if (along < -3 || along > LEN + 3 || Math.abs(lat) > 3.5) b.out = true;
    }
    b.m.position.set(b.x, b.y, b.z);
  }

  clack(x, z, k, jack) {
    const g = this.game, A = g.audio, d = dist(x, z, g.player.x, g.player.z);
    if (!A || !A.ctx || d > 40) return;
    const v = (jack ? 0.05 : 0.14) * k * (1 - d / 40);
    A.tone(jack ? 1900 : 2650, 0.05, v, 'triangle'); A.tone(jack ? 3100 : 4180, 0.035, v * 0.6, 'sine');
    A.noiseBurst(0.025, 3800, v * 0.9, 2, 'bandpass');
  }

  thud(x, z) {
    const g = this.game, A = g.audio, d = dist(x, z, g.player.x, g.player.z);
    if (A && A.ctx && d < 30) A.noiseBurst(0.09, 700, 0.12 * (1 - d / 30), 0.7);
    if (g.effects && g.effects.puff && d < 40) for (let i = 0; i < 2; i++) g.effects.puff(x, 0.04, z, rand.range(-0.3, 0.3), 0.15, rand.range(-0.3, 0.3), 0.05, 0.22, 0.8, 0.25);
  }

  // A line from a player (the human's teammate when it is his turn).
  say(p, kind, opts) {
    const g = this.game, Gm = this.G;
    if (!g.speech || !p) return false;
    if (p === g.player && Gm) p = Gm.players[(p.pet ? p.pet.i : 2) ^ 2];
    return g.speech.say(p, kind, opts);
  }

  // Who holds the point: the team of the live boule nearest the jack.
  nearest(Gm) {
    let best = null, bd = 1e9;
    const J = Gm.jack;
    for (const b of Gm.balls) {
      if (!b.live || b.out) continue;
      const d = dist(b.x, b.z, J.x, J.z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  moving(Gm) {
    if (Gm.jack.live && (Gm.jack.air || Gm.jack.vx || Gm.jack.vz)) return true;
    for (const b of Gm.balls) if (b.live && (b.air || b.vx || b.vz)) return true;
    return false;
  }

  // Launch a boule (or the jack) from the thrower's hand.
  launch(p, b, aimX, aimZ, rollFrac, apex) {
    const Gm = this.G, fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const hx = p.x + fx * 0.45 - fz * 0.15, hz = p.z + fz * 0.45 + fx * 0.15, hy = 0.42;
    const D = dist(hx, hz, aimX, aimZ), L = D * (1 - rollFrac);
    const ux = (aimX - hx) / D, uz = (aimZ - hz) / D;
    const vy0 = Math.sqrt(2 * G * Math.max(0.2, apex - hy)), tUp = vy0 / G, tDn = Math.sqrt(2 * (apex - b.r) / G), Tf = tUp + tDn;
    const vh = L / Tf;
    b.x = hx; b.y = hy; b.z = hz; b.vx = ux * vh; b.vz = uz * vh; b.vy = vy0;
    b.air = true; b.live = true; b.out = false; b.carreau = false; b.hit = false;
    b.landV = Math.sqrt(2 * ROLL * (b.team < 0 ? JACK_ROLL : 1) * Math.max(0, D - L));
    b.m.visible = true; b.m.position.set(hx, hy, hz);
    Gm.lastBall = b;
  }

  // --- The game itself.
  play(dt) {
    const g = this.game, pl = g.player, Gm = this.G, P = Gm.players;
    Gm.T += dt;
    const fx = Gm.cx + Gm.ux * 7, fz = Gm.cz + Gm.uz * 7; // (looking down the pitch)
    // The waiting ones: at their places, watching the jack.
    const J = Gm.jack, lookX = J.live ? J.x : fx, lookZ = J.live ? J.z : fz;
    for (let i = 0; i < 4; i++) {
      const p = P[i], O = p.pet;
      if (p === Gm.thrower && Gm.phase !== 'count' && Gm.phase !== 'gather') continue;
      if (O.job) continue;
      const s = this.slot(Gm, i);
      O.tx = s.x; O.tz = s.z; O.fx = lookX; O.fz = lookZ; O.anim = 'idle'; O.fast = false;
    }
    switch (Gm.phase) {
      case 'jack': case 'turn': {
        const p = Gm.thrower, O = p.pet;
        if (Gm.T < 0) return;
        if (p === pl) { this.humanTurn(dt); return; }
        O.tx = Gm.cx; O.tz = Gm.cz; O.fast = false;
        const tx = Gm.phase === 'jack' ? fx : J.x, tz = Gm.phase === 'jack' ? fz : J.z;
        O.fx = tx; O.fz = tz;
        if (!O.there) { O.anim = 'idle'; Gm.aimT = 0; return; }
        // Someone in the line: the throw waits.
        if (!O.throwT) {
          const rx = pl.x - Gm.cx, rz = pl.z - Gm.cz, al = rx * Gm.ux + rz * Gm.uz, la = Math.abs(rx * Gm.uz - rz * Gm.ux);
          if (al > 0.8 && al < 11 && la < 1.4 && !pl.vehicle) {
            O.anim = 'idle';
            if (g.speech && (Gm.lineT || 0) <= 0) { this.say(p, 'petanqueMove', { cd: 5 }); Gm.lineT = 6; }
            if (Gm.human && !g.hud.helpLocked) g.hud.help('Écartez-vous : vous êtes dans le jeu');
            return;
          }
          O.anim = 'bouleAim';
          if (p.h.cupMesh) {
            p.h.bouleGone = false;
            const jk = Gm.phase === 'jack';
            p.h.cupMesh.geometry = jk ? JACK_GEO : BALL_GEO; p.h.cupMesh.material = jk ? JACK_MAT : BOULE_MATS[O.team];
          }
          if ((Gm.aimT = (Gm.aimT || 0) + dt) < (Gm.phase === 'jack' ? 1 : O.aimFor || 1.6)) return;
          O.throwT = 0.001; O.released = false;
        }
        O.anim = 'boule';
        O.throwT += dt;
        if (!O.released && O.throwT >= RELEASE) {
          O.released = true;
          p.h.bouleGone = true;
          this.release(p);
        }
        if (O.throwT >= THROW_T) {
          O.throwT = 0; Gm.aimT = 0; O.anim = 'idle';
          Gm.phase = 'rolling'; Gm.T = 0;
        }
        return;
      }
      case 'rolling': {
        if (this.moving(Gm) || Gm.T < 0.8) return;
        this.comment();
        this.next();
        return;
      }
      case 'count': this.count(dt); return;
      case 'gather': this.gather(dt); return;
      case 'done': {
        // Handshakes all round, then off.
        for (let i = 0; i < 4; i++) { const O = P[i].pet; O.anim = Gm.T < 3 ? 'shake' : 'idle'; const q = P[i ^ 1]; O.fx = q.x; O.fz = q.z; }
        if (Gm.human && !Gm.paid) {
          Gm.paid = true;
          if (Gm.score[0] >= Gm.target) { g.addMoney(STAKE * 2); g.hud.toast(`Partie gagnée ${Gm.score[0]} à ${Gm.score[1]} : +${STAKE * 2} €`); g.stats.petanqueWins = (g.stats.petanqueWins || 0) + 1; }
          else g.hud.toast(`Partie perdue ${Gm.score[0]} à ${Gm.score[1]}. La mise est pour eux.`);
        }
        if (Gm.T > 6) this.breakUp();
        return;
      }
    }
  }

  // The throw itself: the jack 6 to 9 m out, or a boule pointed at the
  // jack, or a shot at the boule holding the point.
  release(p) {
    const Gm = this.G, O = p.pet, J = Gm.jack, sk = O.skill;
    if (Gm.phase === 'jack') {
      const d = rand.range(6, 9), lat = rand.range(-0.6, 0.6), wx = Gm.uz, wz = -Gm.ux;
      this.launch(p, J, Gm.cx + Gm.ux * d + wx * lat, Gm.cz + Gm.uz * d + wz * lat, 0.3, 1.1);
      return;
    }
    let b = null;
    for (const x of Gm.balls) if (x.team === O.team && x.owner === (O.i >> 1) && !x.live) { b = x; break; }
    if (!b) for (const x of Gm.balls) if (x.team === O.team && !x.live) { b = x; break; }
    if (!b) return;
    O.left--;
    b.team = O.team;
    const err = 1.45 - sk;
    const S = Gm.shot;
    if (S && S.target && S.target.live) {
      // Tir au fer: straight onto it, a high lob.
      const t = S.target, e = 0.2 * err;
      this.launch(p, b, t.x + rand.range(-e, e), t.z + rand.range(-e, e), 0, 2.0 + rand.range(0, 0.4));
      // (a miss on the gravel still carries a little way)
      b.landV = 0.9 + rand.range(0, 1.2);
    } else {
      const D = dist(Gm.cx, Gm.cz, J.x, J.z);
      // (now and then a bad one: twice the error)
      const k = err * (D / 8) * (rand() < 0.12 ? 2 : 1);
      const eLen = (rand() + rand() - 1) * 1.3 * k, eLat = (rand() + rand() - 1) * 0.6 * k;
      const wx = Gm.uz, wz = -Gm.ux, u = (J.x - Gm.cx) / D, v = (J.z - Gm.cz) / D;
      const ax = J.x + u * eLen + wx * eLat, az = J.z + v * eLen + wz * eLat;
      // (demi-portée: lands half to three-quarters of the way, rolls on)
      this.launch(p, b, ax, az, rand.range(0.25, 0.45), rand.range(1.3, 2.1));
    }
  }

  // After a boule stops: a word from someone, the next to throw.
  comment() {
    const g = this.game, Gm = this.G, b = Gm.lastBall, P = Gm.players, J = Gm.jack;
    if (!g.speech || !b) return;
    const thr = Gm.thrower, mate = P[thr.pet.i ^ 2], opp = P[(thr.pet.i + 1) & 3];
    if (b === J) { if (rand() < 0.5) this.say(mate, 'petanqueJack', { cd: 3 }); return; }
    const n = this.nearest(Gm);
    if (b.carreau) { this.say(mate, 'petanqueCarreau', { force: true }); return; }
    if (b.hit) { this.say(mate, 'petanqueHit', { cd: 2 }); return; }
    if (b.out) { this.say(opp, 'petanqueOut', { cd: 3 }); return; }
    if (n === b) { this.say(rand() < 0.5 ? mate : thr, 'petanqueGood', { cd: 3 }); return; }
    const d = dist(b.x, b.z, J.x, J.z);
    if (d > 0.7 && rand() < 0.6) {
      const D0 = dist(Gm.cx, Gm.cz, J.x, J.z), Db = dist(Gm.cx, Gm.cz, b.x, b.z);
      this.say(rand() < 0.5 ? opp : thr, Db < D0 ? 'petanqueShort' : 'petanqueLong', { cd: 3 });
    }
  }

  next() {
    const Gm = this.G, P = Gm.players, J = Gm.jack;
    Gm.T = 0; Gm.shot = null;
    if (Gm.lastBall === J) {
      // A jack out of the strip or too short/long is thrown again.
      const d = dist(Gm.cx, Gm.cz, J.x, J.z);
      if (J.out || d < 5.2 || d > 10.5) { J.live = false; J.m.visible = false; Gm.phase = 'jack'; Gm.T = -1; return; }
      Gm.phase = 'turn'; // (the jack's thrower plays the first boule)
      this.aimFor(Gm.thrower);
      return;
    }
    const left = [0, 0];
    for (const p of P) left[p.pet.team] += p.pet.left;
    if (J.out) {
      // The jack knocked out: void, unless one team alone still has
      // boules (it scores them).
      const t = left[0] && !left[1] ? 0 : left[1] && !left[0] ? 1 : -1;
      if (t >= 0) {
        Gm.score[t] += left[t];
        if (this.game.speech) this.say(P[t], `Le bouchon est mort ! ${left[t]} pour nous.`, { force: true });
        Gm.lastTeam = t;
      } else {
        Gm.void = true;
        if (this.game.speech) this.say(P[Gm.thrower.pet.team ^ 1], 'petanqueJackOut', { force: true });
      }
      Gm.phase = 'gather'; Gm.T = 0;
      return;
    }
    const n = this.nearest(Gm);
    let team;
    if (!left[0] && !left[1]) { Gm.phase = 'count'; Gm.T = 0; Gm.cnt = null; return; }
    if (!n) team = left[Gm.thrower.pet.team ^ 1] ? Gm.thrower.pet.team ^ 1 : Gm.thrower.pet.team;
    else team = left[n.team ^ 1] ? n.team ^ 1 : n.team;
    // The one of that team with more boules left.
    const a = P[team], b = P[team + 2];
    const p = a.pet.left > b.pet.left ? a : b.pet.left > a.pet.left ? b : (Gm.turn++ & 1 ? a : b);
    Gm.thrower = p;
    Gm.phase = 'turn';
    // Shoot or point: the other team's boule sits right by the jack.
    if (n && n.team !== team && dist(n.x, n.z, J.x, J.z) < 0.45 && rand() < 0.45 + 0.3 * p.pet.skill) Gm.shot = { target: n };
    this.aimFor(p);
  }

  aimFor(p) { p.pet.aimFor = rand.range(1.2, 2.6); }

  // End of the end: who scores, measured if it is close.
  count(dt) {
    const g = this.game, Gm = this.G, P = Gm.players, J = Gm.jack;
    if (!Gm.cnt) {
      const live = Gm.balls.filter((b) => b.live && !b.out);
      live.sort((a, b) => dist(a.x, a.z, J.x, J.z) - dist(b.x, b.z, J.x, J.z));
      let team = -1, pts = 0;
      if (live.length) {
        team = live[0].team;
        for (const b of live) { if (b.team !== team) break; pts++; }
      }
      const close = live.length > 1 && live[1].team !== team && dist(live[1].x, live[1].z, J.x, J.z) - dist(live[0].x, live[0].z, J.x, J.z) < 0.08;
      let who = team >= 0 ? P[team + (rand() < 0.5 ? 0 : 2)] : P[0];
      if (who === g.player) who = P[who.pet.i ^ 2];
      const wx = Gm.uz, wz = -Gm.ux, side = rand() < 0.5 ? 1 : -1;
      Gm.cnt = { team, pts, close, who, x: J.x - Gm.ux * 0.35 + wx * side * 0.25, z: J.z - Gm.uz * 0.35 + wz * side * 0.25, t: 0, said: false };
      who.pet.job = true; who.pet.fast = false;
    }
    const C = Gm.cnt, O = C.who.pet;
    O.tx = C.x; O.tz = C.z; O.fx = J.x; O.fz = J.z;
    if (!O.there) { O.anim = 'idle'; return; }
    C.t += dt;
    O.anim = C.t < (C.close ? 3.2 : 1.4) ? 'measure' : 'idle';
    if (C.close && C.t > 0.4 && !C.said0 && g.speech) { C.said0 = true; this.say(C.who, 'petanqueMeasure', { force: true }); }
    if (C.t > (C.close ? 3.6 : 1.8) && !C.said) {
      C.said = true;
      if (C.team >= 0) Gm.score[C.team] += C.pts;
      if (g.speech) {
        const s = Gm.score, a = s[C.team >= 0 ? C.team : 0], b = s[C.team >= 0 ? C.team ^ 1 : 1];
        this.say(C.who, C.pts > 1 ? `${C.pts} pour nous ! ${a} à ${b}.` : C.pts === 1 ? `Un point. ${a} à ${b}.` : 'Personne ne marque.', { force: true });
      }
    }
    if (C.t > (C.close ? 5.5 : 3.6)) { O.job = false; Gm.phase = 'gather'; Gm.T = 0; Gm.lastTeam = C.team; }
  }

  // Everyone picks up his boules, then the next end from the jack's side.
  gather(dt) {
    const Gm = this.G, P = Gm.players, B = Gm.balls;
    const pl = this.game.player;
    if (!Gm.pick) {
      Gm.pick = [];
      for (let i = 0; i < 4; i++) {
        const list = [];
        for (const b of B) if (b.live && b.team === (i & 1) && (b.owner === (i >> 1) || P[i ^ 2] === pl) && dist(b.x, b.z, Gm.cx, Gm.cz) < 18) list.push(b);
        if (i === 0 && Gm.jack.live) list.push(Gm.jack);
        Gm.pick.push({ list: P[i] === pl ? [] : list, t: 0 });
        P[i].pet.job = P[i] !== pl;
      }
    }
    let busy = false;
    for (let i = 0; i < 4; i++) {
      const p = P[i], O = p.pet, K = Gm.pick[i];
      if (!K.list.length) { O.job = false; continue; }
      busy = true;
      const b = K.list[0];
      // (stopping 0.4 m short, facing it)
      const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz) || 1;
      if (O.there && d < 0.75) {
        O.anim = 'measure'; O.fx = b.x; O.fz = b.z;
        if ((K.t += dt) > 0.7) { b.live = false; b.m.visible = false; b.vx = b.vz = 0; K.list.shift(); K.t = 0; O.there = false; }
      } else { O.tx = b.x - dx / d * 0.45; O.tz = b.z - dz / d * 0.45; O.fx = b.x; O.fz = b.z; O.anim = 'idle'; O.fast = d > 6; }
    }
    if (busy && Gm.T < 40) return;
    for (const b of B) { b.live = false; b.m.visible = false; b.vx = b.vz = 0; b.out = false; }
    Gm.jack.live = false; Gm.jack.m.visible = false;
    Gm.pick = null;
    for (const p of P) { p.pet.job = false; p.pet.left = 3; }
    // Thirteen: the game is won.
    const w = Gm.score[0] >= Gm.target ? 0 : Gm.score[1] >= Gm.target ? 1 : -1;
    if (w >= 0) {
      const g = this.game;
      this.say(P[w], 'petanqueWin', { force: true });
      Gm.phase = 'done'; Gm.T = 0;
      return;
    }
    if (!Gm.void) { Gm.side ^= 1; Gm.end++; }
    if (Gm.lastTeam >= 0 && !Gm.void) Gm.jackTeam = Gm.lastTeam;
    Gm.void = false;
    this.place(Gm);
    Gm.phase = 'jack'; Gm.T = -2;
    Gm.thrower = P[Gm.jackTeam + (Gm.end & 1 ? 2 : 0)];
    // Late, or rain coming: that was the last end (with the player in,
    // only a real downpour stops it, and the stake is given back).
    if (Gm.human ? WEATHER.rain > 0.35 : !this.season()) {
      if (Gm.human) { this.game.addMoney(STAKE); this.game.hud.toast(`La pluie arrête la partie (${Gm.score[0]} à ${Gm.score[1]}) : mise rendue.`); }
      this.breakUp();
    }
  }

  // Walking through the game: the boules get kicked.
  kicks(dt) {
    const g = this.game, pl = g.player, Gm = this.G;
    Gm.kickT -= dt;
    if (pl.vehicle || pl.dead || pl.speed < 0.6) return;
    let any = this.kick(Gm.jack, pl);
    for (const b of Gm.balls) if (this.kick(b, pl)) any = true;
    if (any && Gm.kickT <= 0 && g.speech) {
      Gm.kickT = 4;
      let best = null, bd = 1e9;
      for (const p of Gm.players) { const d = dist(p.x, p.z, pl.x, pl.z); if (d < bd) { bd = d; best = p; } }
      if (best) this.say(best, 'petanqueKick', { force: true });
      g.stats.boulesKicked = (g.stats.boulesKicked || 0) + 1;
    }
  }

  // --- The player joins in: in place of one of them, in his team, a
  // quick game to 7 for a 20 € stake.
  offer(d) {
    const g = this.game, pl = g.player, Gm = this.G;
    if (d > 3.2 || pl.vehicle || pl.dead || g.police.wanted > 0 || Gm.phase === 'done' || Gm.phase === 'count') return;
    if (!g.hud.helpLocked) g.hud.help(`E : demander à jouer (mise ${STAKE} €)`);
    if (!g.input.take('KeyE')) return;
    if (g.money < STAKE) { g.hud.toast(`Il faut ${STAKE} € pour la mise.`); return; }
    this.join();
  }

  join() {
    const g = this.game, pl = g.player, Gm = this.G, P = Gm.players;
    // (the one who leaves: off on his own)
    const out = P[2];
    if (out.h.cupMesh) { out.h.cupMesh.removeFromParent(); out.h.cupMesh = null; }
    out.brain = null; out.persistent = false; out.pet = null; out.state = 'wander'; out.timer = rand.range(3, 6);
    this.say(out, 'petanqueGive', { force: true });
    P[2] = pl;
    pl.pet = { G: Gm, i: 2, team: 0, left: 3, skill: 1, tx: pl.x, tz: pl.z, fx: 0, fz: 0, anim: 'idle', there: true, h0: 0, charge: 0, throwT: 0 };
    // (a boule in his hand while he aims)
    Gm.oldCup = pl.h.cupMesh || null;
    const hm = new THREE.Mesh(BALL_GEO, BOULE_MATS[0]);
    hm.position.set(0, -0.33, 0.02);
    (pl.h.avatar && pl.h.avatar.holder ? pl.h.avatar.holder : pl.h.elbowR).add(hm);
    pl.h.cupMesh = hm;
    g.addMoney(-STAKE);
    Gm.human = pl; Gm.target = TARGET_HUMAN; Gm.paid = false;
    // A new game from nothing.
    for (const b of Gm.balls) { b.live = false; b.m.visible = false; b.vx = b.vz = 0; b.out = false; }
    Gm.jack.live = false; Gm.jack.m.visible = false; Gm.pick = null; Gm.cnt = null;
    for (const p of P) { p.pet.left = 3; p.pet.job = false; p.pet.throwT = 0; }
    Gm.score = [0, 0]; Gm.end = 0; Gm.void = false; Gm.shot = null;
    this.place(Gm);
    Gm.jackTeam = 0; Gm.thrower = P[0]; Gm.phase = 'jack'; Gm.T = -2;
    this.say(P[0], 'petanqueJoin', { force: true });
    g.hud.toast(`Partie en ${TARGET_HUMAN} points, mise ${STAKE} €. À votre tour, dans le rond : visez avec la caméra, maintenez E pour doser, relâchez pour lancer (Maj : tirer).`);
  }

  // The player out of the game (it ended, or he left it).
  unhuman(forfeit = false) {
    const g = this.game, pl = g.player, Gm = this.G;
    if (!Gm || !Gm.human) return;
    if (pl.h.cupMesh && pl.h.cupMesh !== Gm.oldCup) { pl.h.cupMesh.removeFromParent(); pl.h.cupMesh = Gm.oldCup; }
    pl.h.bouleGone = false;
    pl.pet = null;
    Gm.aim.visible = Gm.dot.visible = false;
    Gm.human = null;
    if (forfeit) {
      g.hud.toast('Partie abandonnée : la mise est perdue.');
      this.breakUp();
    }
  }

  // The player's turn: in the circle, aimed with the camera, the strength
  // set by holding E (it swings up and down), thrown on release; Shift
  // for a shot (straight onto a boule).
  humanTurn(dt) {
    const g = this.game, pl = g.player, Gm = this.G, O = pl.pet, inp = g.input, J = Gm.jack;
    const jk = Gm.phase === 'jack';
    if (O.throwT > 0) {
      O.throwT += dt;
      pl.gest = 'boule'; pl.gestT = 0.1;
      if (!O.released && O.throwT >= RELEASE) { O.released = true; pl.h.bouleGone = true; this.releaseHuman(); }
      if (O.throwT >= THROW_T) { O.throwT = 0; Gm.phase = 'rolling'; Gm.T = 0; }
      return;
    }
    if (dist(pl.x, pl.z, Gm.cx, Gm.cz) > 0.6) {
      Gm.aim.visible = Gm.dot.visible = false; O.charge = 0;
      if (!g.hud.helpLocked) g.hud.help(jk ? 'À vous de lancer le cochonnet : entrez dans le rond' : 'À vous de jouer : entrez dans le rond');
      return;
    }
    const yaw = g.cam.yaw, ax = -Math.sin(yaw), az = -Math.cos(yaw);
    pl.heading = Math.atan2(ax, az);
    pl.gest = 'bouleAim'; pl.gestT = 0.12; pl.h.bouleGone = false;
    if (pl.h.cupMesh) { pl.h.cupMesh.geometry = jk ? JACK_GEO : BALL_GEO; pl.h.cupMesh.material = jk ? JACK_MAT : BOULE_MATS[0]; }
    const held = inp.down.has('KeyE');
    if (held) O.charge += dt;
    const k = 0.5 - 0.5 * Math.cos(O.charge * 2.4);
    const tir = !jk && (inp.down.has('ShiftLeft') || inp.down.has('ShiftRight'));
    const D = jk ? 6 + 3 * k : 1.5 + 10.5 * k, L = tir ? D : D * 0.65;
    Gm.aim.visible = Gm.dot.visible = true;
    Gm.aim.position.set(pl.x + ax * L, 0.015, pl.z + az * L);
    Gm.dot.position.set(pl.x + ax * D, 0.015, pl.z + az * D);
    Gm.dot.visible = !tir;
    if (!g.hud.helpLocked) g.hud.help(`Force ${Math.round(k * 100)} % (${D.toFixed(1)} m) · E maintenu : doser, relâcher : lancer${jk ? '' : ' · Maj : tirer'}`);
    if (!held && O.wasHeld && O.charge > 0.08) {
      O.aimD = D; O.tir = tir; O.ax = ax; O.az = az;
      O.throwT = 0.001; O.released = false; O.charge = 0;
      Gm.aim.visible = Gm.dot.visible = false;
    }
    O.wasHeld = held;
  }

  releaseHuman() {
    const pl = this.game.player, Gm = this.G, O = pl.pet;
    // (a hand is never quite steady)
    const D = O.aimD * (1 + rand.range(-0.05, 0.05)), da = rand.range(-0.035, 0.035);
    const c = Math.cos(da), s = Math.sin(da), ax = O.ax * c + O.az * s, az = -O.ax * s + O.az * c;
    const tx = pl.x + ax * D, tz = pl.z + az * D;
    if (Gm.phase === 'jack') { this.launch(pl, Gm.jack, tx, tz, 0.3, 1.1); return; }
    let b = null;
    for (const x of Gm.balls) if (x.team === 0 && x.owner === 1 && !x.live) { b = x; break; }
    if (!b) for (const x of Gm.balls) if (x.team === 0 && !x.live) { b = x; break; }
    if (!b) return;
    O.left--;
    if (O.tir) { this.launch(pl, b, tx, tz, 0, 2.1); b.landV = 0.9 + rand.range(0, 1.2); }
    else this.launch(pl, b, tx, tz, 0.35, 1.6);
  }

  kick(b, pl) {
    if (!b.live || b.air) return false;
    const dx = b.x - pl.x, dz = b.z - pl.z, r = 0.32 + b.r;
    if (dx * dx + dz * dz > r * r) return false;
    const s = pl.speed * (b.team < 0 ? 1.6 : 0.9) + 0.4;
    b.vx = Math.sin(pl.heading) * s + rand.range(-0.5, 0.5); b.vz = Math.cos(pl.heading) * s + rand.range(-0.5, 0.5);
    b.x += Math.sin(pl.heading) * 0.05; b.z += Math.cos(pl.heading) * 0.05;
    this.clack(b.x, b.z, 0.5, b.team < 0);
    return true;
  }

  // Passers-by stop to watch a while.
  watchers(dt) {
    const g = this.game, Gm = this.G;
    if ((Gm.specT -= dt) > 0) return;
    Gm.specT = 2.5;
    const mx = Gm.S.x + Gm.S.ux * LEN / 2, mz = Gm.S.z + Gm.S.uz * LEN / 2;
    let took = 0;
    for (const p of g.peds.list) {
      if (took >= 1) break;
      if (p.dead || p.cop || p.inVehicle || p.persistent || p.brain || p.rag || p.state !== 'wander' || p.petSeen) continue;
      if (Math.abs(p.x - mx) + Math.abs(p.z - mz) > 16) continue;
      p.petSeen = true;
      if (rand() > 0.3) continue;
      p.releaseActivity();
      p.state = 'watch'; p.timer = rand.range(10, 30); p.speed = 0; p.faceP = Gm.jack.live ? Gm.jack : { x: mx, z: mz };
      took++;
    }
  }
}
