// Café terraces with service: on the open terrace nearest the player where
// someone sits, a waiter comes out of the door, takes the order at a table,
// goes back in and brings the coffee out, the cup left on the table. The
// player sat at a terrace is served too: 2.50 €, and while the coffee lasts
// the rest brings health back to the full (75 on a plain bench).

import * as THREE from 'three';
import { Ped } from './peds.js';
import { BODY_MAT, cupGeo } from '../entities/humanoid.js';
import { dist, rand, dampAngle } from '../util.js';

const PRICE = 2.5;
const TOP = 0.748; // (the table top, world/terraces.js)
// (matched to the closest wardrobe: white shirt under a dark jacket)
const OUTFIT = { skin: 0xd9a585, hair: 0x2b1d14, top: 0xf2f1ec, bottom: 0x1a2030, shoes: 0x111111, hat: null, hairStyle: 'short', sleeves: 'long', jacket: 0x22283a, legs: 'pants', hood: false, neck: 'collar', matchLook: true };

function walkTo(p, x, z, dt, near, speed = 1.45) {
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

// Who sits at a bench of a terrace (the player counts).
function sitterAt(b, pl) {
  if (!b.seats) return null;
  for (let i = 0; i < b.seats.length; i++) { const o = b.seats[i]; if (o) return { o, slot: i }; }
  return pl.sit && pl.sit.b === b ? { o: pl, slot: pl.sit.slot } : null;
}

function waiterBrain(p, dt) {
  const g = p.game, W = g.waiters, S = W.s;
  if (!S || S.p !== p) { p.brain = null; return; }
  if (p.state === 'hands' || S.scared) { W.scatter(); return; }
  const pl = g.player, J = S.job;
  // (the customer gone: back in)
  if (J && J.phase !== 'back' && J.phase !== 'serve' && !W.stillThere(J)) { J.phase = 'back'; }
  if (!J) {
    // At the door between rounds.
    p.speed = 0; p.anim = 'idle';
    p.heading = p.vh = dampAngle(p.heading, S.face, 4, dt);
    return;
  }
  J.t += dt;
  if (J.phase === 'go' || J.phase === 'bring') {
    p.anim = J.phase === 'bring' ? 'cup' : 'walk';
    if (walkTo(p, J.sx, J.sz, dt, 0.3) || J.t > 25) {
      J.phase = J.phase === 'go' ? 'take' : 'serve'; J.wt = J.phase === 'take' ? rand.range(2, 3) : 0.9; J.t = 0;
      if (J.phase === 'take' && J.o === pl && g.speech) g.speech.say(p, 'waiterHello', { force: true });
    }
    if (p.speed > 0 && J.phase !== 'bring') p.anim = 'walk';
    return;
  }
  if (J.phase === 'take' || J.phase === 'serve') {
    p.speed = 0;
    p.heading = dampAngle(p.heading, Math.atan2(J.b.x - p.x, J.b.z - p.z), 6, dt);
    p.anim = J.phase === 'take' ? 'talk' : 'shake';
    if ((J.wt -= dt) > 0) return;
    if (J.phase === 'take') { J.phase = 'in'; J.wt = rand.range(7, 11); return; }
    W.serve(J);
    J.phase = 'back';
    return;
  }
  if (J.phase === 'in' || J.phase === 'back') {
    p.anim = 'walk';
    if (walkTo(p, S.dx, S.dz, dt, 0.3) || J.t > 40) {
      if (J.phase === 'back') { S.job = null; S.rest = rand.range(8, 20); return; }
      // Inside, behind the counter, a moment; then out with the cup.
      p.speed = 0; p.anim = 'idle';
      if ((J.wt -= dt) <= 0) { J.phase = 'bring'; J.t = 0; }
    }
  }
}

export class Waiters {
  constructor(game) {
    this.game = game;
    this.s = null;
    this.cups = [];
    this.scanT = 0;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (pl.coffeeT > 0) pl.coffeeT -= dt;
    // The cups left on tables: cleared once their table is empty a while.
    for (let i = this.cups.length - 1; i >= 0; i--) {
      const c = this.cups[i];
      const left = !c.b.seats || !c.b.seats[c.slot];
      const mine = pl.sit && pl.sit.b === c.b && pl.sit.slot === c.slot;
      c.idle = left && !mine ? c.idle + dt : 0;
      if (c.idle > 25 || dist(c.b.x, c.b.z, pl.x, pl.z) > 90 || c.b.closed) { c.m.removeFromParent(); this.cups.splice(i, 1); }
    }
    const S = this.s;
    if (S) {
      const p = S.p, d = dist(p.x, p.z, pl.x, pl.z);
      if (p.removed || p.dead || d > 70 || S.t.closed) { this.dispose(); return; }
      if (!S.scared && (p.rag || p.fly || p.brain !== waiterBrain)) { S.scared = true; this.scatter(); return; }
      if (!S.scared && g.time - (g.weapons.lastShotT ?? -99) < 0.3 && d < 40) { S.scared = true; this.scatter(); return; }
      if (S.scared) { if (d > 50) this.dispose(); return; }
      // The next order.
      if (!S.job && (S.rest -= dt) <= 0) this.nextJob(S);
      if (!S.job) { S.idleT += dt; if (S.idleT > 90) this.dispose(); } else S.idleT = 0;
      return;
    }
    if ((this.scanT -= dt) > 0) return;
    this.scanT = 1.5;
    if (g.interior || g.police.wanted > 0) return;
    this.start();
  }

  // The nearest open terrace within 30 m with someone sitting: its waiter
  // comes out of its door.
  start() {
    const g = this.game, pl = g.player, list = g.world.benches || [];
    let best = null, bd = 30;
    for (const b of list) {
      if (!b.terrace || b.closed) continue;
      const dx = Math.abs(b.x - pl.x), dz = Math.abs(b.z - pl.z);
      if (dx > bd || dz > bd) continue;
      const d = Math.hypot(dx, dz);
      if (d < bd && sitterAt(b, pl)) { bd = d; best = b; }
    }
    if (!best) return;
    const t = best.terrace, f = t.f, tx = f.nz, tz = -f.nx;
    const h = f.w / 2, de = Math.max(-h + 0.8, Math.min(h - 0.8, f.e || 0));
    const dx = f.x + tx * de + f.nx * 0.45, dz = f.z + tz * de + f.nz * 0.45;
    if (g.grid.blocked(dx, dz)) return;
    const p = new Ped(g, dx, dz, { outfit: { ...OUTFIT, skin: rand.pick([0xd9a585, 0xb98a68, 0x8a5a3c, 0xe8bfa0]), hair: rand.pick([0x2b1d14, 0x111111, 0x6a4a2a]) }, persistent: true, name: 'Serveur' });
    p.heading = p.vh = Math.atan2(f.nx, f.nz);
    p.brain = waiterBrain;
    g.peds.list.push(p);
    this.s = { p, t, dx, dz, face: p.heading, job: null, rest: rand.range(1, 3), idleT: 0, scared: false, served: new Set() };
  }

  // The player first (sat a few seconds and not served yet), else a table
  // of this terrace with someone and no cup.
  nextJob(S) {
    const g = this.game, pl = g.player;
    if (pl.sit && pl.sit.b.terrace === S.t && !pl.sit.b.closed && !S.served.has(pl) && (pl.sitT || 0) > 2.5) {
      this.job(S, pl.sit.b, pl.sit.slot, pl);
      return;
    }
    const cand = [];
    for (const b of S.t.benches) {
      if (!b.seats || this.cupAt(b)) continue;
      for (let i = 0; i < b.seats.length; i++) { const o = b.seats[i]; if (o && o !== pl && !S.served.has(o)) { cand.push([b, i, o]); break; } }
    }
    if (!cand.length) { S.rest = rand.range(4, 8); return; }
    const [b, i, o] = rand.pick(cand);
    this.job(S, b, i, o);
  }

  job(S, b, slot, o) {
    const f = S.t.f, q = b.slots ? b.slots[slot] : null;
    // (to stand on the street side of the table, by the customer's chair)
    let sx = b.x + f.nx * 0.7, sz = b.z + f.nz * 0.7;
    if (q) { sx += (q.x - b.x) * 0.5; sz += (q.z - b.z) * 0.5; }
    S.served.add(o);
    S.job = { b, slot, o, phase: 'go', t: 0, wt: 0, sx, sz };
  }

  stillThere(J) {
    const pl = this.game.player;
    if (J.o === pl) return !!(pl.sit && pl.sit.b === J.b && pl.sit.slot === J.slot);
    return !!(J.b.seats && J.b.seats[J.slot] === J.o && !J.o.dead);
  }

  cupAt(b) { for (const c of this.cups) if (c.b === b) return true; return false; }

  // The cup on the table, before the customer; the player pays.
  serve(J) {
    const g = this.game, pl = g.player;
    if (!this.stillThere(J)) return;
    if (J.o === pl) {
      if (g.money < PRICE) { if (g.speech) g.speech.say(this.s.p, 'waiterBroke', { force: true }); return; }
      g.addMoney(-PRICE);
      pl.coffeeT = 120;
      g.hud.toast('Un café en terrasse : 2,50 €. Rester assis vous remet d’aplomb.');
      if (g.speech) g.speech.say(this.s.p, 'waiterServe', { force: true });
      g.stats.coffees = (g.stats.coffees || 0) + 1;
    }
    const q = J.b.slots ? J.b.slots[J.slot] : J.b, k = 0.55;
    const m = new THREE.Mesh(cupGeo(), BODY_MAT);
    m.userData.noBatch = true; m.castShadow = true;
    m.position.set(J.b.x + (q.x - J.b.x) * k, TOP + 0.06, J.b.z + (q.z - J.b.z) * k);
    m.rotation.y = rand() * 6.28;
    g.scene.add(m);
    this.cups.push({ m, b: J.b, slot: J.slot, idle: 0 });
  }

  scatter() {
    const S = this.s;
    if (!S) return;
    S.scared = true; S.job = null;
    const p = S.p, pl = this.game.player;
    p.brain = null; p.persistent = false;
    if (!p.dead) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 8; }
  }

  dispose() {
    const S = this.s;
    if (!S) return;
    const p = S.p;
    if (!p.removed && !S.scared) { p.remove(); const i = this.game.peds.list.indexOf(p); if (i >= 0) this.game.peds.list.splice(i, 1); }
    this.s = null;
    this.scanT = 4;
  }

  scare(x, z) { const S = this.s; if (S && !S.scared && dist(S.p.x, S.p.z, x, z) < 40) this.scatter(); }

  reset() {
    this.dispose();
    for (const c of this.cups) c.m.removeFromParent();
    this.cups = [];
    if (this.game.player) this.game.player.coffeeT = 0;
  }
}
