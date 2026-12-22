// How armed men fight him together, the Baron's crews, the gangs, hit men
// (the police share the legs, travel()). They used to walk straight at him
// through the walls' eyes and stand there shooting. Now:
//  - they know only what one of them sees or hears, and pass it on. Lost,
//    he is looked for where he was last seen, then round about;
//  - they go round the blocks (grid.findPath) instead of leaning on them;
//  - cover behind cars (cover.js) or at a street corner, peeking to shoot;
//  - while some keep his head down, others go round and take him from the
//    side; a badly hurt one falls back out of sight first;
//  - dug in on one spot too long, he gets a bottle on fire, shouted out
//    before it is thrown;
//  - of a crowd of them only the nearest two aim true at once.

import { makeRng, dist, dampAngle, clamp, wrapAngle } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x3a91c7);

const LOS_T = 0.14; // s between two looks of one man
const LOST = 1.6; // s out of everyone's sight: lost
const HINT = 16; // s lost: someone in the street has seen him pass
const AIMERS = 2;
const CAMP_R = 4, CAMP_T = 6;

export class Tactics {
  constructor(game) {
    this.game = game;
    this.know = { x: 0, z: 0, t: -99, seen: -99, lost: false };
    this.men = [];
    this.next = [];
    this.reset();
  }

  reset() {
    this.men.length = this.next.length = 0;
    this.t = 0; this.flankAt = 0; this.throwAt = 0;
    this.camp = { x: 0, z: 0, t: 0 };
    this.know.t = this.know.seen = -99; this.know.lost = false;
  }

  // ---- The group, once a frame (before the people) ----------------------------
  update(dt) {
    const g = this.game, pl = g.player, K = this.know;
    // (who asked to fight since the last frame)
    const was = this.men; this.men = this.next; this.next = was; was.length = 0;
    const men = this.men;
    if (!men.length || g.interior || pl.dead) { this.camp.t = 0; return; }
    let see = null, best = 1e9;
    for (const p of men) { const A = p.tac; if (A.los && A.d < best) { best = A.d; see = p; } }
    // (his own shots give him away, roughly)
    if (see) {
      if (K.lost && g.time - K.seen > 4 && g.speech) g.speech.say(see, 'goonFound', { cd: 3 });
      K.x = pl.x; K.z = pl.z; K.t = K.seen = g.time; K.lost = false;
    } else if (g.weapons.lastShotT > K.t + 0.4 && men.some((p) => p.tac.d < 60)) { K.x = pl.x + rnd.range(-3, 3); K.z = pl.z + rnd.range(-3, 3); K.t = g.time; }
    else if (g.time - K.t > HINT) { K.x = pl.x + rnd.range(-11, 11); K.z = pl.z + rnd.range(-11, 11); K.t = g.time - LOST - 0.1; }
    if (!K.lost && g.time - K.t > LOST) {
      K.lost = true;
      if (g.time - K.seen < 5 && g.speech) g.speech.say(men[Math.floor(rnd() * men.length)], 'goonLost', { cd: 5 });
    }
    // On one spot, on foot, for how long.
    const C = this.camp;
    if (pl.vehicle || (dist(pl.x, pl.z, C.x, C.z) > CAMP_R)) { C.x = pl.x; C.z = pl.z; C.t = 0; } else C.t += dt;
    if ((this.t -= dt) > 0) return;
    this.t = 0.5;
    this.orders(see);
  }

  orders(see) {
    const g = this.game, pl = g.player, men = this.men, K = this.know;
    // The nearest ones with him in sight aim; the others shoot to pin him.
    men.sort(nearer);
    let n = 0, flank = 0, left = 0;
    for (const p of men) {
      const A = p.tac;
      A.aims = !A.los || n++ < AIMERS;
      if (A.flank) { flank++; left += A.flank.side; }
    }
    if (!see || K.lost || (pl.vehicle && pl.vehicle.speed > 3) || pl.surrender || pl.cuffed) return;
    if (men.length > 1 && flank < Math.min(3, men.length >> 1) && g.time > this.flankAt) {
      for (let i = men.length - 1; i >= 0; i--) {
        const p = men[i], A = p.tac;
        if (A.flank || A.back || A.d < 9 || A.d > 45 || p.throwT > 0 || p.suppT > 0 || p.health < 40 || g.time < (A.flankCd || 0)) continue;
        A.flankCd = g.time + rnd.range(9, 14);
        const side = left > 0 ? -1 : left < 0 ? 1 : p.id % 2 ? 1 : -1;
        if (!(A.flank = this.wayRound(p, side) || this.wayRound(p, -side))) continue;
        p.cover = null; p.crouch = false; A.corner = null;
        this.flankAt = g.time + rnd.range(2.5, 4.5);
        if (g.speech) g.speech.say(p, 'goonFlank', { cd: 4 });
        break;
      }
    }
    if (this.camp.t > CAMP_T && g.time > this.throwAt && !pl.vehicle && !pl.swim && (pl.y || 0) < 1) this.flush();
  }

  // A way to his side, wide of him first: { way: [{x, z}, {x, z}], ... }.
  wayRound(p, side) {
    const g = this.game, G = g.grid, pl = g.player;
    const a0 = Math.atan2(p.x - pl.x, p.z - pl.z), d = p.tac.d;
    for (const [da, r] of WAYS) {
      const a = a0 + side * da, x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      if (!G.reachable(x, z) || !G.lineOfSight(x, z, pl.x, pl.z)) continue;
      if (this.men.some((o) => o !== p && dist(o.x, o.z, x, z) < 4)) continue;
      const way = [{ x, z }], m = a0 + side * da * 0.5, R = Math.max(r + 5, d * 0.95);
      const mx = pl.x + Math.sin(m) * R, mz = pl.z + Math.cos(m) * R;
      if (G.reachable(mx, mz)) way.unshift({ x: mx, z: mz });
      return { way, i: 0, side, until: g.time + 13, x0: pl.x, z0: pl.z };
    }
    return null;
  }

  // Dug in: a bottle on fire, called out first (never by one's own people).
  flush() {
    const g = this.game, pl = g.player;
    this.throwAt = g.time + 2;
    for (const p of g.peds.list) if (!p.dead && p.persistent && !p.removed && dist(p.x, p.z, pl.x, pl.z) < 5.5) return;
    for (const p of this.men) {
      const A = p.tac;
      if (!A.bottles || !A.los || A.d < 9 || A.d > 24 || A.back || p.suppT > 0.4 || p.disarmT > 0) continue;
      A.bottles--;
      p.throwT = 0.95; p.crouch = false; p.cover = null; A.corner = null;
      const a = rnd() * Math.PI * 2, o = rnd.range(0.3, 1.6);
      A.throwAt = { x: pl.x + Math.sin(a) * o, z: pl.z + Math.cos(a) * o };
      this.throwAt = g.time + rnd.range(13, 20);
      this.camp.t = 0;
      if (g.speech) g.speech.say(p, 'goonThrow', { force: true });
      return;
    }
  }

  // ---- One man, each frame (his brain) --------------------------------------------
  // o: { acc, rate: [s, s], range (m he closes in to), cover: false,
  //      bottles: how many he carries }.
  fight(p, dt, o = NONE) {
    const g = this.game, pl = g.player;
    let A = p.tac;
    if (!A) A = p.tac = { los: false, losT: (p.id % 7) * 0.02, d: 0, aims: true, flank: null, back: null, corner: null, cornerT: 0, bottles: o.bottles ?? (p.id % 3 === 0 ? 1 : 0), legs: null };
    this.next.push(p);
    p.speed = 0; p.anim = 'idle';
    if (g.interior || pl.dead) { p.cover = null; p.crouch = false; A.los = false; return; }
    const K = this.know, d = A.d = dist(p.x, p.z, pl.x, pl.z);
    if ((A.losT -= dt) <= 0) {
      A.losT = LOS_T;
      const los = d < 70 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
      // (a moment to bring the gun to bear on someone who just showed)
      if (los && !A.los) p.shootCd = Math.max(p.shootCd || 0, rnd.range(0.3, 0.6));
      A.los = los;
    }
    const face = Math.atan2(pl.x - p.x, pl.z - p.z);
    if (p.throwT > 0) { this.throwing(p, A, dt); return; }
    if (this.fallBack(p, A, dt)) return;
    const range = o.range ?? 30, fast = pl.vehicle && pl.vehicle.speed > 3;
    if (A.flank && this.goRound(p, A, dt, fast)) { if (A.los && p.anim === 'aim') this.shoot(p, A, dt, d, face, o); return; }
    if (!A.los || d > range) {
      p.cover = null; p.crouch = false;
      // (a corner to peek from: out of his sight is where he belongs)
      if (A.corner && d < range && this.peek(p, A, dt, face)) { if (A.los) this.shoot(p, A, dt, d, face, o); return; }
      A.corner = null;
      if (K.lost && !A.los) this.look(p, A, dt);
      else if (A.los) this.travel(p, pl.x, pl.z, dt, 4.6);
      else this.travel(p, K.x, K.z, dt, 4.6);
      if (A.los && d < 45) this.shoot(p, A, dt, d, face, o);
      return;
    }
    A.hunt = null;
    // Behind the nearest car, else at a corner: duck, up, shoot.
    let cs = null;
    if (o.cover !== false && d > 5 && !fast) {
      cs = A.corner ? null : g.cover.aiUpdate(p, dt, pl.x, pl.z);
      if (cs === 'move' || cs === 'duck') return;
      if (!cs && this.peek(p, A, dt, face)) { this.shoot(p, A, dt, d, face, o); return; }
    } else { p.cover = null; p.crouch = false; A.corner = null; }
    p.anim = 'aim';
    p.heading = dampAngle(p.heading, face, 10, dt);
    if (!cs) {
      // Pinned by his fire in the open: a crouch, no shot.
      if (p.suppT > 0.7) { p.anim = 'cover'; p.shootCd = Math.max(p.shootCd || 0, 0.3); }
      else if (d < 8 || (d > 15 && this.men.length > 1)) {
        // Too close: aside while shooting. Far, in the open: closer, gun up.
        const h0 = p.heading;
        p.speed = d < 8 ? 2.2 : 1.7;
        p.heading = p.steerFree(d < 8 ? face + (Math.PI / 2) * (p.id % 2 ? 1 : -1) : face + (p.id % 2 ? 0.5 : -0.5), true);
        p.move(dt, true);
        p.heading = h0;
      }
    }
    this.shoot(p, A, dt, d, face, o);
  }

  shoot(p, A, dt, d, face, o) {
    const g = this.game, pl = g.player;
    if (d > 45) return;
    p.shootCd = (p.shootCd ?? 0.5) - dt;
    if (p.shootCd > 0) return;
    const r = o.rate || RATE, acc = (o.acc ?? 0.16) * (A.aims ? 1 : 0.45);
    p.shootCd = rnd.range(r[0], r[1]) * (A.aims ? 1 : 1.6);
    p.heading = face;
    // (Jo, his partner, fighting by his side: a target too)
    const jo = g.partner && g.partner.drawFire(p, d);
    if (jo) { p.heading = Math.atan2(jo.x - p.x, jo.z - p.z); g.weapons.npcShoot(p, jo, acc * clamp(1.35 - dist(p.x, p.z, jo.x, jo.z) / 40, 0.3, 1.1)); }
    else g.weapons.npcShoot(p, pl, acc * clamp(1.35 - d / 40, 0.3, 1.1));
  }

  throwing(p, A, dt) {
    const g = this.game, t0 = p.throwT;
    p.throwT -= dt;
    p.anim = 'throwG'; p.vs = Math.max(0, (p.vs || 0) - dt * 20);
    if (A.throwAt) p.heading = dampAngle(p.heading, Math.atan2(A.throwAt.x - p.x, A.throwAt.z - p.z), 10, dt);
    if (t0 > 0.38 && p.throwT <= 0.38 && A.throwAt) { g.combat.npcThrow('molotov', p, A.throwAt.x, A.throwAt.z); A.throwAt = null; }
    p.shootCd = Math.max(p.shootCd || 0, 0.6);
  }

  // Badly hurt: once, out of his sight for a few seconds.
  fallBack(p, A, dt) {
    const g = this.game, pl = g.player;
    if (!A.back) {
      if (A.fled || p.health >= 40 || !A.los || A.d > 32) return false;
      A.fled = true;
      const q = this.hidden(p, 5, 18);
      if (!q) return false;
      A.back = { x: q.x, z: q.z, until: g.time + 9, rest: rnd.range(3, 5) };
      A.flank = null; A.corner = null; p.cover = null; p.crouch = false;
      if (g.speech) g.speech.say(p, 'goonHurt', { cd: 4 });
    }
    const B = A.back;
    if (g.time > B.until) { A.back = null; return false; }
    if (dist(p.x, p.z, B.x, B.z) > 0.9) { this.travel(p, B.x, B.z, dt, 5); return true; }
    B.rest -= dt;
    if (B.rest < 0 || (A.los && A.d < 14)) { A.back = null; p.crouch = false; return false; }
    p.anim = 'cover'; p.crouch = true;
    p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 5, dt);
    return true;
  }

  // A spot r0..r1 m off, out of his sight, not towards him.
  hidden(p, r0, r1) {
    const g = this.game, G = g.grid, pl = g.player, a0 = Math.atan2(p.x - pl.x, p.z - pl.z);
    for (let k = 0; k < 24; k++) {
      const a = a0 + (k % 2 ? 1 : -1) * ((k >> 1) % 6) * 0.35, r = r0 + ((r1 - r0) * (k % 8)) / 7;
      const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
      if (G.reachable(x, z) && !G.lineOfSight(x, z, pl.x, pl.z)) return { x, z };
    }
    return null;
  }

  // On his way to his side. False: there, or not worth it any more.
  goRound(p, A, dt, fast) {
    const g = this.game, pl = g.player, F = A.flank, q = F.way[F.i];
    if (fast || g.time > F.until || dist(pl.x, pl.z, F.x0, F.z0) > 9 || A.d < 5) { A.flank = null; return false; }
    if (dist(p.x, p.z, q.x, q.z) < 1.6 && ++F.i >= F.way.length) { A.flank = null; return false; }
    const w = F.way[F.i], last = F.i === F.way.length - 1;
    const near = last && A.los && A.d < 17;
    this.travel(p, w.x, w.z, dt, near ? 3 : 5.2, near ? 'aim' : 'run');
    return true;
  }

  // Lost: each to a spot of his own round where he was last, a look about.
  look(p, A, dt) {
    const g = this.game, K = this.know;
    let H = A.hunt;
    if (!H || H.k !== K.t || g.time > H.until) {
      const first = !H || H.k !== K.t, r = first ? (p.id % 3) * 3 : clamp((g.time - K.t) * 1.6, 8, 26), a = rnd() * Math.PI * 2;
      const G = g.grid, q = G.landing(K.x + Math.sin(a) * r, K.z + Math.cos(a) * r, 12) || K;
      H = A.hunt = { x: q.x, z: q.z, k: K.t, until: g.time + rnd.range(8, 13), wait: rnd.range(1, 2.2) };
    }
    if (dist(p.x, p.z, H.x, H.z) > 1.4) { this.travel(p, H.x, H.z, dt, A.d > 40 ? 4.4 : 3.1); return; }
    p.anim = 'aim';
    p.heading += Math.sin(g.time * 1.4 + p.id) * dt * 1.5;
    if ((H.wait -= dt) <= 0) H.until = 0;
  }

  // ---- Street corners --------------------------------------------------------------------
  // At a wall he can step out from: hidden a while, a step out to shoot.
  peek(p, A, dt, face) {
    const g = this.game, pl = g.player;
    let C = A.corner;
    if (C && (g.time > C.until || dist(pl.x, pl.z, C.x0, C.z0) > 6)) C = A.corner = null;
    if (!C) {
      if ((A.cornerT -= dt) > 0 || this.cornerAt === g.time) return false;
      this.cornerAt = g.time; // (one man looks for one a frame)
      A.cornerT = 3;
      if (!(C = A.corner = this.findCorner(p))) return false;
    }
    C.phase -= dt;
    const at = C.out ? C.o : C.i, d = dist(p.x, p.z, at.x, at.z);
    if (!C.there) {
      // (on his way to it)
      if (dist(p.x, p.z, C.i.x, C.i.z) < 0.7) { C.there = true; C.phase = rnd.range(0.4, 1); }
      else { this.travel(p, C.i.x, C.i.z, dt, 4.8); return true; }
    }
    if (C.phase <= 0 || (C.out && p.suppT > 0.6)) { C.out = !C.out; C.phase = C.out ? rnd.range(1.2, 2) : rnd.range(0.9, 1.8); }
    p.crouch = false;
    if (d > 0.25) {
      const h = Math.atan2(at.x - p.x, at.z - p.z), k = Math.min(1, (2.4 * dt) / d);
      p.x += (at.x - p.x) * k; p.z += (at.z - p.z) * k;
      p.moved = true; p.speed = 1.8;
      p.heading = dampAngle(p.heading, C.out ? face : h, 9, dt);
      p.anim = C.out ? 'aim' : 'walk';
    } else {
      p.anim = 'aim';
      p.heading = dampAngle(p.heading, face, 10, dt);
    }
    if (!C.out) p.shootCd = Math.max(p.shootCd || 0, 0.25);
    return true;
  }

  findCorner(p) {
    const g = this.game, G = g.grid, pl = g.player;
    for (let r = 1; r <= 9; r += 2) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
        if (!G.reachable(x, z) || G.lineOfSight(x, z, pl.x, pl.z) || dist(x, z, pl.x, pl.z) < 7) continue;
        for (const [ox, oz] of STEP) {
          const nx = x + ox, nz = z + oz;
          if (!G.reachable(nx, nz) || !G.lineOfSight(nx, nz, pl.x, pl.z) || !G.clearPath(x, z, nx, nz, 0.2)) continue;
          if (this.men.some((o) => o !== p && o.tac.corner && dist(o.tac.corner.i.x, o.tac.corner.i.z, x, z) < 1.4)) continue;
          return { i: { x, z }, o: { x: nx, z: nz }, out: false, there: false, phase: 1, until: g.time + rnd.range(10, 16), x0: pl.x, z0: pl.z };
        }
      }
    }
    return null;
  }

  // ---- Legs ------------------------------------------------------------------------------------
  // To (tx, tz) on foot, round whatever stands between: straight when the
  // way is clear, else along a path (one search a frame for the whole town,
  // game.pathAt, shared with the traffic; as the crow flies meanwhile).
  travel(p, tx, tz, dt, speed, anim) {
    const g = this.game, G = g.grid;
    const L = p.legs || (p.legs = { clearT: 0, clear: false, path: null, wi: 1, pathT: 0, x: 0, z: 0, best: 1e9, stall: 0 });
    const d = dist(p.x, p.z, tx, tz);
    if (dist(L.x, L.z, tx, tz) > 5) { L.x = tx; L.z = tz; L.path = null; L.pathT = 0; L.clearT = 0; L.best = 1e9; L.stall = 0; }
    if ((L.clearT -= dt) <= 0) {
      L.clearT = 0.35;
      // (only its first 40 m: far enough to choose a way)
      const k = Math.min(1, 40 / (d || 1));
      L.clear = G.clearPath(p.x, p.z, p.x + (tx - p.x) * k, p.z + (tz - p.z) * k, 0.3);
      if (L.clear) L.path = null;
    }
    if (d < L.best - 0.3) { L.best = d; L.stall = 0; } else L.stall += dt;
    let gx = tx, gz = tz;
    if (!L.clear) {
      L.pathT -= dt;
      if (L.pathT <= 0 && d < 160 && g.pathAt !== g.time) {
        g.pathAt = g.time;
        L.path = G.findPath(p.x, p.z, tx, tz, 6000, 0.5);
        L.pathT = L.path ? 4 : 2.5; L.wi = 1; L.stall = 0;
      }
      const P = L.path;
      if (P && P.length > 1) {
        while (L.wi < P.length - 1 && dist(p.x, p.z, P[L.wi].x, P[L.wi].z) < 1.3) L.wi++;
        gx = P[L.wi].x; gz = P[L.wi].z;
        if (L.stall > 6) { L.pathT = 0; L.stall = 0; L.best = d; }
      }
    }
    p.speed = speed; p.anim = anim || (speed > 3 ? 'run' : 'walk');
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(gx - p.x, gz - p.z), true, 1.6), 9, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    // (gun up on the move: his eyes on him, not on his feet)
    if (p.anim === 'aim' && Math.abs(wrapAngle(Math.atan2(g.player.x - p.x, g.player.z - p.z) - p.heading)) > 1.9) p.anim = 'run';
    return d;
  }
}

const NONE = {}, RATE = [0.55, 1.2];
const WAYS = [[1.8, 11], [1.45, 11], [2.2, 10], [1.8, 15], [1.2, 12], [1.45, 7], [2.5, 13]];
const STEP = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const nearer = (a, b) => a.tac.d - b.tac.d;
