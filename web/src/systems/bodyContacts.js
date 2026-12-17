// Bodies, cars and people meeting for real, below and beside the hard hits
// of peds.js (a car at a run or more throws whoever it strikes):
//
// - nudged: a car rolling at a walk into someone standing does not pass
//   through them any more. The person is pushed out of its way and
//   staggers back, slaps the bonnet, swears; the bold kick the wing. A
//   little faster (or pinned against a wall), off the feet onto the bonnet.
// - run over: a body lying at rest has left the physics (its pose held,
//   activeRagdoll.js freeze()); a car coming at it now wakes it, so the
//   wheels ride over it (the car jolts, the body is pushed and turned)
//   instead of passing through. Someone down but alive is hurt by it.
// - bowled over: a body flying (thrown by a car, a blast, a fall) knocks
//   down the people it meets on its way and loses speed doing it, the
//   player included, instead of passing through the crowd.

import { rand, clamp } from '../util.js';
import { massOf } from '../entities/vehicle.js';

const _reach = [0, 0];
const PED_R = 0.28; // a person standing, round
const KNOCK = 1.7; // m/s into someone: off the feet (below, a stagger)
const BOWL = 3.2; // m/s: a flying body fast enough to knock someone down
const BOWL_R = 0.55; // from the body's axis to a person it meets (limbs out, and their shoulders)

// The car pushing (vx, vz) against p, already inside its outline: which
// face, how deep. Out along the shallower axis of the car's box.
function contact(v, x, z, r) {
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  const dx = x - v.x, dz = z - v.z;
  const la = dx * fx + dz * fz, lc = dx * fz - dz * fx;
  // (to the metal as it is: a crushed end or flank is nearer)
  const e = v.reach ? v.reach(lc, la, _reach) : ((_reach[0] = v.halfW), (_reach[1] = v.halfL), _reach);
  const da = e[1] + r - Math.abs(la), dc = e[0] + r - Math.abs(lc);
  if (da <= 0 || dc <= 0) return null;
  if (da < dc) { const s = la >= 0 ? 1 : -1; return { nx: fx * s, nz: fz * s, d: da, end: true }; }
  const s = lc >= 0 ? 1 : -1;
  return { nx: fz * s, nz: -fx * s, d: dc, end: false };
}

// A person standing (not down, not in a car) against the cars moving slowly
// (g.peds.slow, built once a frame). True if one touched them.
export function slowCars(p, g) {
  const list = g.peds.slow;
  if (!list || !list.length) return false;
  for (const v of list) {
    const r = v.halfL + 1;
    if (v.x - p.x > r || p.x - v.x > r || v.z - p.z > r || p.z - v.z > r) continue;
    if (v.def.tram || v.towBy || v.plunge) continue;
    if ((v.y || 0) > 1.2 || v.lifted) continue;
    const c = contact(v, p.x, p.z, PED_R);
    if (!c) continue;
    const vn = v.vx * c.nx + v.vz * c.nz; // the car's speed into the person
    const tx = p.x + c.nx * (c.d + 0.02), tz = p.z + c.nz * (c.d + 0.02);
    const pinned = g.grid.blocked(tx, tz);
    if (!pinned) { p.x = tx; p.z = tz; }
    if (vn < 0.35 && !pinned) return true;
    if ((p.carBumpT || 0) > g.time) return true;
    p.carBumpT = g.time + 1.4;
    const fromPlayer = v === g.player.vehicle;
    if (fromPlayer) p.flyBy = 'player';
    const sp = Math.max(vn, 0.5);
    if (sp >= KNOCK || (pinned && vn > 0.6)) {
      // Off the feet: the legs swept at the car's speed, the body comes
      // down on the bonnet (or across the boot, reversing).
      p.releaseActivity();
      p.fly = g.bodies && g.bodies.ready
        ? { vx: 0, vz: 0, vy: 0, spin: 0, car: { vx: v.vx, vz: v.vz } }
        : { vx: c.nx * (sp + 0.8), vz: c.nz * (sp + 0.8), vy: 0.6, spin: 1.2 };
      p.hitDir = { x: c.nx, z: c.nz }; p.hitY = 0.6;
      g.audio.impact('flesh', p.x, p.z, clamp(sp / 4, 0.35, 0.8));
      p.damage(3 + sp * (pinned ? 9 : 4), fromPlayer ? 'player' : null, 'runover');
      if (g.speech && !p.dead) g.speech.say(p, 'bumpDown', { cd: 3 });
      if (g.peds.spectate) g.peds.spectate(p.x, p.z, 20, 1);
      // (a car hardly feels it; a scooter, a bicycle do)
      if (!v.dyn) { const keep = 1 - (75 / 1400) / (massOf(v) + 75 / 1400) * 0.5; v.vx *= keep; v.vz *= keep; }
      v.bump = Math.max(v.bump || 0, 0.25);
      return true;
    }
    // A nudge: a stagger back, a hand slapped on the bonnet, a word.
    const k = clamp(sp / KNOCK, 0.3, 1);
    p.h.flinch(c.nx, c.nz, 0.45 + 0.4 * k, 'chest', p.vh ?? p.heading);
    p.shove = { x: c.nx * (1 + 2.2 * k), z: c.nz * (1 + 2.2 * k) };
    g.audio.impact('metal', p.x, p.z, 0.25 + 0.2 * k);
    if (g.speech) g.speech.say(p, 'carNudge', { cd: 3 });
    if (p.persistent || p.brain || p.cop || p.managed) return true;
    p.releaseActivity && p.releaseActivity();
    if (fromPlayer && p.bold && !v.def.bike && v.dent && rand() < 0.45) {
      // The bold give the wing a kick before walking off.
      const x = v.x + (p.x - v.x) * 0.85, z = v.z + (p.z - v.z) * 0.85;
      v.dent(x, z, 2.4);
      g.audio.impact('metal', x, z, 0.6);
      if (g.speech) g.speech.say(p, 'carKick', { cd: 3, force: true });
    } else {
      p.state = 'flee'; p.threat = { x: v.x, z: v.z }; p.timer = rand.range(1.5, 3);
    }
    return true;
  }
  return false;
}

// A body lying still (out of the physics) and a car coming at it: back into
// the physics before the car gets there. True if it woke.
export function wakeUnder(p, g) {
  const r = p.rag;
  if (!r || r.rag || !r.physical || p.dragBy || (p.wakeT || 0) > g.time) return false;
  const lists = [g.peds.slow, g.peds.fast];
  for (const list of lists) {
    if (!list) continue;
    for (const v of list) {
      const reach = v.halfL + 1.6 + v.speed * 0.15;
      if (Math.abs(v.x - p.x) > reach || Math.abs(v.z - p.z) > reach) continue;
      if (v.isBoat || v.def.tram || (v.y || 0) > 1.2) continue;
      // (where the car will be in a moment, against the body's length)
      const ax = p.x + v.vx * 0.15, az = p.z + v.vz * 0.15;
      if (!v.contains(ax, az, 1.0) && !v.contains(p.x, p.z, 1.0)) continue;
      p.wakeT = g.time + 1.2;
      return p.wakeBody ? p.wakeBody() : false;
    }
  }
  return false;
}

// Someone down and alive (shot down, wounded, knocked out) under a car
// rolling over them: hurt by each pass of the car.
export function rolledOver(p, g, list) {
  if (!list || (p.rollT || 0) > g.time) return;
  for (const v of list) {
    const r = v.halfL + 1;
    if (v.x - p.x > r || p.x - v.x > r || v.z - p.z > r || p.z - v.z > r) continue;
    if (v.isBoat || v.def.tram || (v.y || 0) > 1.2) continue;
    if (!v.contains(p.x, p.z, 0.1)) continue;
    p.rollT = g.time + 1.2;
    const fromPlayer = v === g.player.vehicle;
    p.damage(6 + v.speed * 5 * (v.def.bike ? 0.4 : 1), fromPlayer ? 'player' : null, 'runover');
    g.audio.impact('flesh', p.x, p.z, 0.6);
    v.bump = Math.max(v.bump || 0, 0.4);
    return;
  }
}

// A flying ragdoll (rag: activeRagdoll.js, live in the physics) against the
// people standing on its way. who: the body's owner (a Ped or the player),
// skipped. by: whoever threw it ('player' or null).
export function bowl(g, who, rag, by) {
  if (!rag || !rag.rag || !rag.vel || rag.down) return;
  const vx = rag.vel.x, vz = rag.vel.z, s2 = vx * vx + vz * vz;
  if (s2 < BOWL * BOWL || rag.t > 4) return;
  const a = rag.pp, b = rag.headP;
  // (high over the heads: no one is in its way)
  if (Math.min(a.y, b.y) > 1.6) return;
  const hit = rag.bowled || (rag.bowled = new Set());
  const sp = Math.sqrt(s2), ux = vx / sp, uz = vz / sp;
  const x0 = Math.min(a.x, b.x) - BOWL_R, x1 = Math.max(a.x, b.x) + BOWL_R;
  const z0 = Math.min(a.z, b.z) - BOWL_R, z1 = Math.max(a.z, b.z) + BOWL_R;
  const abx = b.x - a.x, abz = b.z - a.z, ab2 = abx * abx + abz * abz || 1e-6;
  const near = (x, z) => {
    if (x < x0 || x > x1 || z < z0 || z > z1) return false;
    const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / ab2, 0, 1);
    const dx = x - (a.x + abx * t), dz = z - (a.z + abz * t);
    return dx * dx + dz * dz < BOWL_R * BOWL_R;
  };
  const E = 0.5 * 75 * s2;
  for (const q of g.peds.list) {
    if (q === who || hit.has(q) || q.dead || q.inVehicle || q.removed || q.rag || q.fly || q.managed || q.hostage) continue;
    if (!near(q.x, q.z)) continue;
    // (only ahead of it: not one it is already moving away from)
    if ((q.x - (a.x + b.x) / 2) * ux + (q.z - (a.z + b.z) / 2) * uz < -0.15) continue;
    hit.add(q);
    q.hitDir = { x: ux, z: uz }; q.hitY = clamp((a.y + b.y) / 2, 0.4, 1.6);
    if (by) q.flyBy = by;
    q.releaseActivity && q.releaseActivity();
    // Hard enough, off the feet with a share of the speed; else a stagger.
    if (sp > 4.2) q.fly = { vx: vx * 0.55, vz: vz * 0.55, vy: 0.5 + sp * 0.04, spin: rand.range(1, 2) };
    else {
      q.h.flinch(ux, uz, 0.9, 'chest', q.vh ?? q.heading);
      q.shove = { x: ux * sp * 0.8, z: uz * sp * 0.8 };
    }
    q.damage(clamp(E / 160, 2, 45), by, 'runover');
    g.audio.impact('flesh', q.x, q.z, clamp(E / 1500, 0.4, 1));
    if (g.speech && !q.dead) g.speech.say(q, 'bumpDown', { cd: 3 });
    if (g.peds.spectate) g.peds.spectate(q.x, q.z, 20, 1);
    // (the body gave up part of its speed to them)
    rag.slowBy(sp > 4.2 ? 0.6 : 0.8);
    return;
  }
  // The player on foot.
  const pl = g.player;
  if (pl !== who && !hit.has(pl) && !pl.dead && !pl.vehicle && !pl.rag && !pl.getup && !(pl.y > 0.6) && near(pl.x, pl.z)) {
    hit.add(pl);
    pl.hitDir = { x: ux, z: uz }; pl.hitY = 1.1;
    pl.hurt(clamp(E / 220, 2, 30));
    if (sp > 4.5) pl.knockDown({ x: vx * 0.5, y: 0.5, z: vz * 0.5 }, 1.2);
    else { pl.h.flinch(ux, uz, 0.9, 'chest', pl.heading); pl.vx += ux * sp * 0.5; pl.vz += uz * sp * 0.5; }
    g.audio.impact('flesh', pl.x, pl.z, clamp(E / 1500, 0.4, 1));
    rag.slowBy(sp > 4.5 ? 0.6 : 0.8);
  }
}
