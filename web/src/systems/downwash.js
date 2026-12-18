// The wind under a helicopter's rotor (the « downwash »), and what it does
// to the street.
//
// A rotor holds the machine up by throwing air down: its thrust T is the
// momentum of that air. Through the disc (area A = πR²) the air goes down at
// v_h = √(T / 2ρA) (momentum theory: ~10 m/s for a light helicopter of two
// tonnes and 10 m of rotor), and further down the wake speeds up to about
// twice that (~20 m/s). Near the ground the column turns and spreads out
// along it as a thin sheet (the « outwash »): fastest a little beyond the
// rotor's tip, then slower and slower further out (~1/r), and only a few
// metres thick. The higher the machine, the more the wake has mixed with
// the air before it reaches the ground: on the skids, people beside it
// stagger in a 15-20 m/s blast; 40 m up (the police over a chase) it is
// a gusty breeze at the foot of the buildings. In forward flight the wake
// is swept back and spread: it barely reaches the street.
//
// What is in that wind takes its drag (F = ½ρ·Cd·A·u²): a person (Cd·A
// ~0.8 m²) leans and walks off at ~6 m/s, staggers past ~14, and is
// thrown off their feet in the gusts past 20-odd; a café chair, a table,
// an open parasol tips over when the push on its middle beats its weight on
// the edge of its foot (they then tumble in the engine, debris.js), pieces
// lying about slide and roll; the trees' crowns whip in the gusts; the dust
// of the ground goes up in a ring (the red of Bellecour's gravel, a mist of
// spray on the river or on a wet street), dead leaves fly. The wind is
// gusty: the wake breaks up in eddies.

import * as THREE from 'three';
import { makeRng, clamp } from '../util.js';
import { T } from '../world/grid.js';
import { isWater, WATER_Y } from '../world/riverScene.js';
import { reliefAt } from '../world/relief.js';
import { WEATHER } from './weather.js';

const rnd = makeRng(0x7d0a5b);
const RHO = 1.225; // kg/m³
const GRAV = 9.81;
const HUB = 1.84; // m: the rotor over the player's machine's root (heli.js)
const NEAR = 160; // m from the player: the wind counts
const CAP = 720; // dust puffs
const PED_CDA = 0.8; // m²: a standing person's drag area
const PED_FLEE = 6; // m/s: they walk off out of it
const PED_STAGGER = 14; // m/s: a step back
const MAX_TREES = 10; // crowns set swaying by the wind at once (each drawn on its own)
const MAX_TIPS = 2; // standing items knocked over in one frame
// What stands free and catches the wind: the share of its box's side it
// fills, and how high on it the wind pushes (the parasol: its canopy).
const WINDY = { chair: [0.45, 1], table: [0.32, 1.15], parasol: [0.55, 1.55], bucket: [0.8, 1], bloom: [0.8, 1], fruit: [0.6, 1] };
const _c = new THREE.Color(), _w = { x: 0, y: 0, z: 0, u: 0 }, _w2 = { x: 0, y: 0, z: 0, u: 0 };

// The machines' weights (kg) and rotor radii (m): the sightseeing one an
// Écureuil-like single engine, the police one a twin like the EC135.
const PLAYER = { m: 2100, R: 5.05 };
const POLICE = { m: 2900, R: 5.1 };
const NEWS = { m: 2250, R: 5.35 };
const CRASH = { m: 2300, R: 5.05 };

export class Downwash {
  constructor(game) {
    this.game = game;
    this.src = []; // this frame's rotors: { x, z, cx, cz, gy, hy, R, vh, Ug, rpk, ph, water }
    this.puffs = null;
    this.tipped = 0;
    this.level = 0;
    this.stats = { peak: 0, people: 0, staggered: 0, knocked: 0, tipped: 0, trees: 0, leaves: 0, puffs: 0 };
    this.on = true;
    this.dustK = 1; // (thickness of the dust, for tests)
    this.prevVy = new WeakMap();
    this.own = new WeakMap(); // per machine: dust owed, its gusts' phase
  }

  reset() {
    this.src.length = 0;
    if (this.puffs) { this.puffs.n = 0; this.puffs.m.visible = false; this.puffs.m.geometry.instanceCount = 0; }
    if (this.level > 0 && this.game.audio.rotorWash) this.game.audio.rotorWash(0, 0);
    this.level = 0;
  }

  // ---- The rotors -----------------------------------------------------------
  // One rotor of thrust Tn (N) at the hub (x, hubY, z), going at (vx, vz).
  addSource(key, x, hubY, z, vx, vz, Tn, spec) {
    const g = this.game;
    if (Tn <= 0) return;
    const A = Math.PI * spec.R * spec.R;
    const vh = Math.sqrt(Tn / (2 * RHO * A));
    // Where the wake meets the ground: under it, left behind as it flies
    // (the air takes h / 1.5 v_h to come down).
    const water0 = isWater(x, z);
    let gy = water0 ? WATER_Y : g.helis ? g.helis.floor(x, z) : 0;
    const h = Math.max(0.5, hubY - gy);
    const tDown = h / (1.5 * vh);
    let cx = x - vx * tDown, cz = z - vz * tDown;
    const water = isWater(cx, cz);
    if (water !== water0) { gy = water ? WATER_Y : g.helis ? g.helis.floor(cx, cz) : 0; }
    // The fully grown wake (2 v_h), mixed with the air on its way down, and
    // swept and spread out by the machine's own speed.
    const V = Math.hypot(vx, vz);
    const R = spec.R;
    const G = 1 / (1 + Math.pow(h / (4 * R), 1.5));
    const fwd = 1 / (1 + (V / (1.5 * vh)) * (V / (1.5 * vh)));
    const Ug = 0.85 * 2 * vh * G * fwd;
    if (Ug < 1.5) return;
    let own = this.own.get(key);
    if (!own) { own = { acc: 0, ph: rnd() * 6.28 }; this.own.set(key, own); }
    this.src.push({ x, z, cx, cz, gy, hy: hubY, h, R, vh, Ug, rpk: 1.2 * R + 0.25 * h, ph: own.ph, own, water });
  }

  gather(dt) {
    const g = this.game, pl = g.player;
    this.src.length = 0;
    const near = (x, z) => Math.abs(x - pl.x) < NEAR && Math.abs(z - pl.z) < NEAR;
    // The player's machine (and any other on the pad or about).
    if (g.helis) for (const h of g.helis.list) {
      if (h.crash || h.dead || h.rotorK < 0.05 || !near(h.x, h.z)) continue;
      const pv = this.prevVy.get(h);
      const ay = pv === undefined || dt <= 0 ? 0 : clamp((h.vy - pv) / dt, -6, 6);
      this.prevVy.set(h, h.vy);
      // On the skids the blades turn at flat pitch (a little thrust); in the
      // air, what holds it up and what it climbs with.
      const k = h.rotorK * h.rotorK;
      const Tn = h.landed ? PLAYER.m * GRAV * 0.3 * k : PLAYER.m * Math.max(0, GRAV + ay) * (h.rotorK > 0.9 ? 1 : k);
      this.addSource(h, h.x, h.y + HUB, h.z, h.vx, h.vz, Tn, PLAYER);
    }
    // The police machine over a chase, the news one higher up.
    const P = g.police && g.police.heli;
    if (P && near(P.x, P.z)) this.addSource(P, P.x, P.y + 1.8, P.z, P.vx, P.vz, POLICE.m * GRAV, POLICE);
    const N = g.news && g.news.heli;
    if (N && near(N.x, N.z)) this.addSource(N, N.x, N.y + 1.8, N.z, N.vx, N.vz, NEWS.m * GRAV, NEWS);
    // A machine going down: what its rotor still gives.
    if (g.heliCrash) for (const r of g.heliCrash.list) {
      if (r.phase !== 'fall' || !r.rotorOn || !near(r.x, r.z)) continue;
      this.addSource(r, r.x, r.y + 1.8, r.z, r.vx || 0, r.vz || 0, CRASH.m * GRAV * clamp(r.power * r.rpm * r.rpm, 0, 1), CRASH);
    }
  }

  // ---- The wind field -----------------------------------------------------
  // The wind (m/s) at (x, y, z) from one rotor, its gusts included: out.x,
  // out.y, out.z and its speed out.u.
  windOf(S, x, y, z, out) {
    out.x = out.y = out.z = out.u = 0;
    const dx = x - S.cx, dz = z - S.cz, r = Math.hypot(dx, dz);
    const R = S.R, rpk = S.rpk;
    if (r > 9 * R + S.h * 0.5) return out;
    const yr = y - S.gy;
    if (yr > S.h || yr < -2.5) return out;
    let ur, uy;
    if (r < rpk) {
      // Under the disc: the column coming down, turning outwards.
      const k = r / rpk;
      ur = S.Ug * k;
      uy = -S.Ug * (1 - k) * 0.9;
    } else {
      // The sheet along the ground: slower further out, a few metres thick.
      ur = S.Ug * Math.pow(rpk / r, 1.15) * Math.exp(-((r / (9 * R)) * (r / (9 * R))));
      const th = 1 + 0.15 * r;
      if (yr > th) ur *= Math.exp(-((yr - th) / (1.5 * th)) * ((yr - th) / (1.5 * th)));
      uy = 0.06 * ur;
    }
    // The gusts: the wake breaks up in eddies (slow swells, quicker puffs,
    // turning a little from side to side).
    const t = this.game.time, a = Math.atan2(dx, dz);
    const gst = 1 + 0.22 * Math.sin(t * 1.9 + S.ph + a * 3) + 0.14 * Math.sin(t * 4.7 + a * 5 + S.ph * 2) + 0.06 * Math.sin(t * 11.3 + a * 7);
    const sw = 0.18 * Math.sin(t * 1.3 + a * 2 + S.ph);
    const nx = r > 1e-3 ? dx / r : 0, nz = r > 1e-3 ? dz / r : 0;
    const c = Math.cos(sw), s = Math.sin(sw);
    out.x = (nx * c - nz * s) * ur * gst;
    out.z = (nz * c + nx * s) * ur * gst;
    out.y = uy * gst;
    out.u = Math.hypot(out.x, out.y, out.z);
    return out;
  }

  // The wind of every rotor at a point.
  windAt(x, y, z, out = _w) {
    out.x = out.y = out.z = out.u = 0;
    for (const S of this.src) {
      this.windOf(S, x, y, z, _w2);
      out.x += _w2.x; out.y += _w2.y; out.z += _w2.z;
    }
    out.u = Math.hypot(out.x, out.y, out.z);
    return out;
  }

  // ---- Each frame -----------------------------------------------------------
  update(dt) {
    const g = this.game;
    if (g.interior || dt <= 0 || !this.on) {
      if (this.level > 0) { this.level = 0; if (g.audio.rotorWash) g.audio.rotorWash(0, 0); }
      return;
    }
    this.gather(dt);
    let peak = 0;
    for (const S of this.src) peak = Math.max(peak, S.Ug);
    this.stats.peak = peak;
    if (this.src.length) {
      this.tipped = 0;
      this.people(dt);
      this.player(dt);
      this.pieces(dt);
      this.standing();
      this.trees(dt);
      this.leaves(dt);
      this.dust(dt);
    } else if (this.level > 0) { this.level = 0; if (g.audio.rotorWash) g.audio.rotorWash(0, 0); }
    if (this.puffs && (this.puffs.n || this.puffs.m.visible)) this.stepPuffs(dt);
  }

  // Passers-by: they lean, turn away and walk off; a step back in the
  // stronger blasts, and off their feet in a gust past what holds them.
  people(dt) {
    const g = this.game, P = g.peds;
    if (!P || !P.list) return;
    for (const S of this.src) {
      const reach = Math.min(9 * S.R, S.rpk * 4.5);
      if (S.Ug < 4) continue;
      for (const p of P.list) {
        if (p.removed || p.inVehicle || p.dead || p.rag || p.fly || (p.y || 0) > 1.5) continue;
        if (Math.abs(p.x - S.cx) > reach || Math.abs(p.z - S.cz) > reach) continue;
        const w = this.windOf(S, p.x, (p.y || 0) + 1, p.z, _w);
        if (w.u < PED_FLEE * 0.8) continue;
        const uh = Math.hypot(w.x, w.z) || 1, nx = w.x / uh, nz = w.z / uh;
        // (each one stands it differently: from a stiff 19 m/s to 26)
        if (p.windHold === undefined) p.windHold = 19 + rnd() * 7;
        const story = p.persistent || p.cop || p.swat || p.brain || p.managed || p.ally;
        if (w.u > p.windHold && !story && (p.windT || 0) < g.time) {
          p.windT = g.time + 4;
          p.fly = { vx: nx * (1.2 + 0.08 * w.u), vz: nz * (1.2 + 0.08 * w.u), vy: 0.6, spin: 1 + rnd() };
          p.flyBy = null;
          if (p.releaseActivity) p.releaseActivity();
          if (g.speech) g.speech.say(p, 'bumpDown', { cd: 3 });
          this.stats.knocked++;
          continue;
        }
        if (w.u > PED_STAGGER && (p.windS || 0) < g.time) {
          p.windS = g.time + 0.9 + rnd() * 0.6;
          if (p.h && p.h.flinch) p.h.flinch(nx, nz, clamp((w.u - PED_STAGGER) / 10, 0.25, 0.8), 'chest', p.vh ?? p.heading);
          p.shove = { x: nx * (w.u - PED_STAGGER + 2) * 0.32, z: nz * (w.u - PED_STAGGER + 2) * 0.32 };
          this.stats.staggered++;
        }
        if (story || w.u < PED_FLEE) continue;
        // Out of it: turned away from the machine, walking off fast.
        if ((p.windF || 0) < g.time) {
          p.windF = g.time + 2.5 + rnd() * 1.5;
          if (p.releaseActivity) p.releaseActivity();
          p.state = 'flee'; p.threat = { x: S.cx, z: S.cz }; p.timer = 2.5 + rnd() * 2;
          this.stats.people++;
          if (g.speech && rnd() < 0.35) g.speech.say(p, 'rotorWash', { cd: 8 });
        }
      }
    }
  }

  // The player on foot: pushed along, braced, thrown down in a big gust.
  player(dt) {
    const g = this.game, pl = g.player;
    let level = 0;
    if (!pl.vehicle && !pl.dead && !pl.swim && !pl.sky && !pl.climb && (pl.y || 0) < 1.5) {
      const w = this.windAt(pl.x, (pl.y || 0) + 1, pl.z, _w);
      level = clamp((w.u - 2.5) / 16, 0, 1);
      const uh = Math.hypot(w.x, w.z);
      if (!pl.rag && uh > 3) {
        const nx = w.x / uh, nz = w.z / uh;
        const F = 0.5 * RHO * PED_CDA * w.u * w.u;
        // (his legs hold ~100 N without a step; past that it moves him)
        const a = Math.max(0, F - 100) / 80;
        pl.vx = (pl.vx || 0) + nx * a * dt; pl.vz = (pl.vz || 0) + nz * a * dt;
        if (w.u > 23 && (pl.windT || 0) < g.time) {
          pl.windT = g.time + 5;
          if (pl.knockDown && pl.knockDown({ x: nx * 2, y: 0.5, z: nz * 2 }, 1)) this.stats.knocked++;
        } else if (w.u > PED_STAGGER && (pl.windS || 0) < g.time && pl.h && pl.h.flinch) {
          pl.windS = g.time + 1.1;
          pl.h.flinch(nx, nz, clamp((w.u - PED_STAGGER) / 12, 0.2, 0.6), 'chest', pl.heading);
        }
      }
      if (w.u > 8 && g.cam) g.cam.shake = Math.max(g.cam.shake || 0, clamp((w.u - 8) / 60, 0, 0.18));
    }
    this.level = level;
    if (g.audio.rotorWash) g.audio.rotorWash(level, clamp(this.stats.peak / 20, 0, 1));
  }

  // Pieces lying or flying (debris.js: furniture, torn wheels and panels):
  // the drag of the wind on them, a little above their middle (they tip).
  pieces(dt) {
    const g = this.game, b = g.bodies, D = g.debris;
    if (!b || !b.ready || b.broken || !b.bi || !D || !D.held) return;
    for (const rec of D.held) {
      const pc = rec.d.piece;
      if (!pc || rec.d.held) continue;
      const p = pc.position;
      const w = this.windAt(p.x, p.y, p.z, _w);
      if (w.u < 4) continue;
      const v = b.bi.GetLinearVelocity(rec.id);
      const rx = w.x - v.GetX(), ry = w.y - v.GetY(), rz = w.z - v.GetZ(), ru = Math.hypot(rx, ry, rz);
      const bx = rec.d.it && D.boxOf ? D.boxOf(rec.d.it) : null;
      const A = bx ? 2 * (bx.hx * bx.hy + bx.hy * bx.hz + bx.hx * bx.hz) : 1.2 * rec.r * rec.r;
      const F = 0.5 * RHO * 1.1 * A * ru;
      // (a body in the wind: the impulse of this frame's drag)
      const J = F * dt;
      b.tmpV.Set(rx * J, ry * J, rz * J);
      b.tmpR.Set(p.x, p.y + (bx ? bx.hy * 0.5 : rec.r * 0.4), p.z);
      b.bi.AddImpulse(rec.id, b.tmpV, b.tmpR);
      if (ru * F > rec.m * 4) { b.bi.ActivateBody(rec.id); D.awake.add(rec); }
    }
  }

  // What stands free (café chairs and tables, parasols, flower buckets):
  // over, when the wind's push on its middle beats its weight on the edge
  // of its foot.
  standing() {
    const g = this.game, D = g.debris;
    if (!D || !D.hash || !D.engine || !D.engine()) return;
    for (const S of this.src) {
      if (S.Ug < 7) continue;
      const reach = Math.min(9 * S.R, S.rpk * 3.5);
      const C = 8;
      for (let cz = Math.floor((S.cz - reach) / C); cz <= Math.floor((S.cz + reach) / C); cz++) for (let cx = Math.floor((S.cx - reach) / C); cx <= Math.floor((S.cx + reach) / C); cx++) {
        const l = D.hash.get(cx + ',' + cz);
        if (!l) continue;
        for (const it of l) {
          if (this.tipped >= MAX_TIPS) return;
          if (it.down || it.off) continue;
          const W = WINDY[it.kind];
          if (!W) continue;
          const bx = D.boxOf(it);
          const w = this.windOf(S, bx.wx, S.gy + bx.cy * W[1], bx.wz, _w);
          const uh = Math.hypot(w.x, w.z);
          if (uh < 6) continue;
          const K = D.kindMass ? D.kindMass(it.kind) : 10;
          const A = 2 * bx.hy * 2 * Math.max(bx.hx, bx.hz) * W[0];
          const F = 0.5 * RHO * 1.15 * A * uh * uh;
          const tip = F * bx.cy * W[1], hold = K * GRAV * Math.min(bx.hx, bx.hz) * 0.9;
          if (tip <= hold) continue;
          const nx = w.x / uh, nz = w.z / uh;
          const v = Math.min(2.5, uh * 0.06), spin = Math.min(5, (tip / hold - 1) * 3 + 1.2);
          if (D.windOver(it, nx * v, 0.25, nz * v, nz * spin, -nx * spin)) { this.tipped++; this.stats.tipped++; }
        }
      }
    }
  }

  // The crowns: the gusts whip them (a swing each time a big one comes).
  trees(dt) {
    const g = this.game, TF = g.treeFall, pl = g.player;
    if (!TF || !TF.on) return;
    for (const S of this.src) {
      if (S.Ug < 6) continue;
      const reach = Math.min(9 * S.R, S.rpk * 3.5);
      TF.near(S.cx, S.cz, reach, (t) => {
        if (t.down || !t.m || (t.sw && (t.windT || 0) > g.time)) return;
        if ((t.windT || 0) > g.time) return;
        if (Math.abs(t.x - pl.x) > 70 || Math.abs(t.z - pl.z) > 70) return;
        const w = this.windOf(S, t.x, S.gy + t.m.H * 0.65, t.z, _w);
        // (below ~6 m/s a crown only rustles: no swing worth drawing the
        // tree on its own for)
        if (w.u < 6) return;
        const uh = Math.hypot(w.x, w.z);
        if (!t.sw && TF.moving.length >= MAX_TREES) return;
        // (the next gust in about a swing of its own)
        const f = 0.55 * Math.sqrt(12 / Math.max(3, t.m.H));
        t.windT = g.time + (0.7 + rnd() * 0.6) / f;
        const nx = uh > 0.1 ? w.x / uh : 1, nz = uh > 0.1 ? w.z / uh : 0;
        const A = clamp(0.00011 * w.u * w.u * Math.sqrt(500 / t.m.mass), 0.002, 0.1);
        TF.sway(t, nx, nz, A, 0, 0.22);
        this.stats.trees++;
      });
    }
  }

  // Dead leaves on the ground blown up and along; the ones in the air
  // carried by it.
  leaves(dt) {
    const g = this.game, TF = g.treeFall;
    const L = TF && TF.leaves;
    if (!L || !L.im.count) return;
    for (let j = 0; j < L.im.count; j++) {
      const p = L.list[j];
      if (!p || p.gone) continue;
      const w = this.windAt(p.x, p.y, p.z, _w);
      if (w.u < 3) continue;
      if (!p.fly) {
        if (w.u < 5 || rnd() > dt * 4) continue;
        p.fly = true; p.age = Math.min(p.age, 20);
        p.vy = 1 + rnd() * 2.5; p.y = Math.max(p.y, 0.05);
        this.stats.leaves++;
      }
      const k = Math.min(1, dt * 3);
      p.vx += (w.x - p.vx) * k; p.vz += (w.z - p.vz) * k;
      p.vy += (w.y * 0.6 + 0.35 * w.u * (0.5 + 0.5 * Math.sin(p.ph + p.age * 3)) - p.vy * 0.2) * dt * 2;
    }
  }

  // ---- Dust and spray ---------------------------------------------------------
  // Up in a ring where the sheet of air leaves the column: the ground's
  // own dust (Bellecour's red gravel, grass bits, the grey of a pavement),
  // a white mist on the river or a wet street.
  dust(dt) {
    const g = this.game, grid = g.grid, wet = WEATHER.wet || 0;
    for (const S of this.src) {
      if (S.Ug < 4.5) continue;
      const O = S.own;
      O.acc = Math.min(40, O.acc + dt * clamp((S.Ug - 4) * 15, 0, 220) * (g.gfx && g.gfx.quality === 'basse' ? 0.5 : 1));
      let tries = 0;
      for (; O.acc >= 1 && tries < 40; tries++) {
        O.acc--;
        const a = rnd() * Math.PI * 2, r = S.rpk * (0.55 + rnd() * rnd() * 1.6);
        const x = S.cx + Math.sin(a) * r, z = S.cz + Math.cos(a) * r;
        const w = this.windOf(S, x, S.gy + 0.3, z, _w);
        const water = S.water && isWater(x, z);
        const ty = water ? T.WATER : grid.type(x, z);
        let a0, thr;
        if (water) { _c.setRGB(0.86, 0.9, 0.93); a0 = 0.5; thr = 5; }
        else if (ty === T.BUILD) { if (S.gy < 1) continue; _c.setRGB(0.6, 0.58, 0.55); a0 = 0.15; thr = 7; }
        else if (wet > 0.3) { _c.setRGB(0.78, 0.8, 0.82); a0 = 0.35 * wet; thr = 6; }
        else if (ty === T.PLAZA) { _c.setRGB(0.6, 0.37, 0.28); a0 = 0.6; thr = 4.5; }
        else if (ty === T.GRASS) { _c.setRGB(0.55, 0.52, 0.38); a0 = 0.22; thr = 6; }
        else { _c.setRGB(0.7, 0.68, 0.64); a0 = 0.25; thr = 7; }
        if (w.u < thr) continue;
        const k = clamp((w.u - thr) / 12, 0.15, 1);
        const gy = water ? WATER_Y : S.gy + reliefAt(x, z);
        this.emit(x, gy + 0.3, z, w.x * 0.7, 0.2 + rnd() * 0.6 * k, w.z * 0.7, 0.9 + rnd() * 0.5, (3.5 + rnd() * 2.5) * (0.6 + 0.6 * k), 1.8 + rnd() * 1.4, a0 * (0.5 + 0.5 * k), gy);
      }
    }
  }

  initPuffs() {
    const g = this.game, cap = CAP;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iDat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', iPos); geo.setAttribute('iDat', iDat); geo.setAttribute('iCol', iCol);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: g.effects.puffTex }, uLight: { value: 1 } },
      vertexShader: `attribute vec3 iPos; attribute vec3 iDat; attribute vec3 iCol; varying vec2 vUv; varying float vA; varying vec3 vC;
        void main() { vUv = uv; vA = iDat.y; vC = iCol;
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          float c = cos(iDat.z), s = sin(iDat.z);
          mv.xy += mat2(c, s, -s, c) * position.xy * iDat.x;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform float uLight; varying vec2 vUv; varying float vA; varying vec3 vC;
        void main() { float a = texture2D(map, vUv).a * vA; if (a < 0.004) discard;
          gl_FragColor = vec4(vC * uLight, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = 2;
    m.userData.noBatch = true; m.userData.noAO = true; m.userData.noOcclude = true; m.userData.noChunk = true;
    m.castShadow = false; m.receiveShadow = false;
    m.visible = false;
    g.scene.add(m);
    this.puffs = { m, cap, n: 0, pos: iPos.array, dat: iDat.array, col: iCol.array, iPos, iDat, iCol,
      vel: new Float32Array(cap * 3), age: new Float32Array(cap), life: new Float32Array(cap),
      s0: new Float32Array(cap), s1: new Float32Array(cap), a0: new Float32Array(cap), rv: new Float32Array(cap), gy: new Float32Array(cap) };
  }

  emit(x, y, z, vx, vy, vz, s0, s1, life, a0, gy) {
    if (!this.puffs) this.initPuffs();
    const C = this.puffs;
    if (C.n >= C.cap) return;
    const i = C.n++;
    C.pos[i * 3] = x; C.pos[i * 3 + 1] = y; C.pos[i * 3 + 2] = z;
    C.vel[i * 3] = vx; C.vel[i * 3 + 1] = vy; C.vel[i * 3 + 2] = vz;
    C.col[i * 3] = _c.r; C.col[i * 3 + 1] = _c.g; C.col[i * 3 + 2] = _c.b;
    C.age[i] = 0; C.life[i] = life; C.s0[i] = s0; C.s1[i] = s1; C.a0[i] = a0 * this.dustK; C.gy[i] = gy;
    C.rv[i] = (rnd() - 0.5) * 1.6;
    C.dat[i * 3 + 2] = rnd() * 6.28;
    this.stats.puffs++;
  }

  // The puffs carried by the wind where they are (and slowing as it does),
  // swelling and thinning out.
  stepPuffs(dt) {
    const C = this.puffs, g = this.game;
    const { pos, dat, vel, age, life, s0, s1, a0, rv, col, gy } = C;
    const k = 1 - Math.exp(-2.2 * dt);
    for (let i = 0; i < C.n; i++) {
      age[i] += dt;
      if (age[i] >= life[i]) {
        const j = --C.n;
        if (j !== i) {
          for (let c = 0; c < 3; c++) { pos[i * 3 + c] = pos[j * 3 + c]; vel[i * 3 + c] = vel[j * 3 + c]; dat[i * 3 + c] = dat[j * 3 + c]; col[i * 3 + c] = col[j * 3 + c]; }
          age[i] = age[j]; life[i] = life[j]; s0[i] = s0[j]; s1[i] = s1[j]; a0[i] = a0[j]; rv[i] = rv[j]; gy[i] = gy[j];
          i--;
        }
        continue;
      }
      const t = age[i] / life[i];
      const w = this.src.length ? this.windAt(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], _w) : (_w.x = _w.y = _w.z = 0, _w);
      vel[i * 3] += (w.x - vel[i * 3]) * k;
      vel[i * 3 + 2] += (w.z - vel[i * 3 + 2]) * k;
      vel[i * 3 + 1] += (w.y * 0.5 - vel[i * 3 + 1]) * k * 0.5 + 0.25 * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const size = s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t));
      pos[i * 3 + 1] = Math.max(pos[i * 3 + 1] + vel[i * 3 + 1] * dt, gy[i] + size * 0.35);
      dat[i * 3] = size;
      dat[i * 3 + 1] = a0[i] * Math.min(1, age[i] * 5) * Math.pow(1 - t, 1.4);
      dat[i * 3 + 2] += rv[i] * dt * (1 - t);
    }
    C.m.visible = C.n > 0;
    C.m.geometry.instanceCount = C.n;
    if (!C.n) return;
    C.iPos.needsUpdate = true; C.iDat.needsUpdate = true; C.iCol.needsUpdate = true;
    // Lit like the street: full by day, dim under the lamps at night.
    const night = g.sky ? g.sky.night || 0 : 0;
    C.m.material.uniforms.uLight.value = 0.95 * (1 - night) + 0.12 * night;
  }
}
