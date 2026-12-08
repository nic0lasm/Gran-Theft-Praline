// Taking cover, as in third-person shooters: crouch behind a parked car, a
// wall corner, a tree trunk or a parapet, slide along it, stand up (low
// cover) or lean out past the edge (tall cover) to shoot, duck back down.
// Crouched, a person is a smaller target and the cover stops the bullets.
// Mission gunmen use the same rules: they run to the far side of the
// nearest car and pop up to shoot.

import { T } from '../world/grid.js';
import { dist, clamp, dampAngle } from '../util.js';

const GAP = 0.55; // from the cover's surface to the body's centre
const REACH = 2.4; // how far a cover can be taken from

// Closest point of a vehicle's footprint (grown by r) to (x, z), with the
// outward normal there.
function carPoint(v, x, z, r = 0) {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  const lx = x - v.x, lz = z - v.z;
  // Local axes: across (W) = (cos h, -sin h), along (L) = (sin h, cos h).
  const px = lx * c - lz * s, pz = lx * s + lz * c;
  const W = v.halfW + r, L = v.halfL + r;
  const qx = clamp(px, -W, W), qz = clamp(pz, -L, L);
  let nx = px - qx, nz = pz - qz;
  let nl = Math.hypot(nx, nz);
  if (nl < 1e-4) { // inside: push out through the nearest side
    if (W - Math.abs(px) < L - Math.abs(pz)) { nx = Math.sign(px) || 1; nz = 0; } else { nx = 0; nz = Math.sign(pz) || 1; }
    nl = 1;
  }
  nx /= nl; nz /= nl;
  return {
    x: v.x + qx * c + qz * s, z: v.z - qx * s + qz * c,
    nx: nx * c + nz * s, nz: -nx * s + nz * c,
    d: Math.hypot(px - qx, pz - qz),
  };
}

export class CoverSystem {
  constructor(game) {
    this.game = game;
    this.active = null; // { kind: 'car'|'wall', v, nx, nz, low, peek, edge }
    this.offer = null;
    this.scanT = 0;
    this.stand = 0; // 0 crouched → 1 standing / leaning out
    this.lean = 0;
    this.blindT = 0; // blind fire: the gun over the top / round the edge, the body down
    this.side = 0;
    this.keyLabel = 'Q';
    try {
      // Physical key Q is A on a French keyboard.
      navigator.keyboard?.getLayoutMap?.().then((m) => { const k = m.get('KeyQ'); if (k) this.keyLabel = k.toUpperCase(); }).catch(() => {});
    } catch (e) { /* not supported */ }
  }

  reset() { this.leave(false); this.offer = null; }

  // Best cover within reach of (x, z), preferring the one in front of `face`.
  find(x, z, face, ignoreCar = null) {
    const g = this.game;
    let best = null, bs = 1e9;
    const fx = Math.sin(face), fz = Math.cos(face);
    const score = (d, nx, nz) => d - 0.6 * Math.max(0, -(nx * fx + nz * fz));
    if (!g.interior) {
      for (const v of g.vehicles) {
        if (v === ignoreCar || v.def.bike || v.dead || v.speed > 1.5 || v.boat) continue;
        if (Math.abs(v.x - x) > 8 || Math.abs(v.z - z) > 8) continue;
        const p = carPoint(v, x, z);
        if (p.d > REACH) continue;
        const s = score(p.d, p.nx, p.nz);
        if (s < bs) { bs = s; best = { kind: 'car', v, x: p.x, z: p.z, nx: p.nx, nz: p.nz, low: !v.def.van }; }
      }
    }
    // Walls and obstacles on the 1 m grid: march 16 rays outwards.
    const grid = g.grid;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
      let px = x, pz = z;
      for (let s = 0.25; s <= REACH; s += 0.15) {
        const qx = x + dx * s, qz = z + dz * s;
        const t = grid.type(qx, qz);
        if (t === T.BUILD || t === T.OBST) {
          // Normal: the cell face crossed between the last free point and this one.
          const cx = Math.floor(qx - grid.minX) !== Math.floor(px - grid.minX);
          const nx = cx ? -Math.sign(dx) : 0, nz = cx ? 0 : -Math.sign(dz);
          if (!nx && !nz) break;
          // The surface point on that face.
          const sx = cx ? (dx > 0 ? Math.floor(qx - grid.minX) + grid.minX : Math.floor(qx - grid.minX) + 1 + grid.minX) : px;
          const sz = cx ? pz : (dz > 0 ? Math.floor(qz - grid.minZ) + grid.minZ : Math.floor(qz - grid.minZ) + 1 + grid.minZ);
          const d = Math.hypot(sx - x, sz - z);
          const sc = score(d, nx, nz);
          if (sc < bs) { bs = sc; best = { kind: 'wall', v: null, x: sx, z: sz, nx, nz, low: t === T.OBST && !!g.interior, obst: t === T.OBST }; }
          break;
        }
        if (t === T.WATER) break;
        px = qx; pz = qz;
      }
    }
    return best;
  }

  // Is there cover behind (x, z) along -n (the surface within ~0.9 m)?
  covered(c, x, z) {
    if (c.kind === 'car') {
      const p = carPoint(c.v, x, z);
      return p.d < GAP + 0.35 ? p : null;
    }
    const grid = this.game.grid;
    for (let s = 0.2; s <= GAP + 0.4; s += 0.1) {
      const t = grid.type(x - c.nx * s, z - c.nz * s);
      if (t === T.BUILD || t === T.OBST) return { x: x - c.nx * s, z: z - c.nz * s, nx: c.nx, nz: c.nz, d: s };
    }
    return null;
  }

  enter(c) {
    const pl = this.game.player;
    this.active = { ...c, edge: 0 };
    this.stand = 0;
    this.lean = 0;
    this.base = { x: c.x + c.nx * GAP, z: c.z + c.nz * GAP };
    pl.x = this.base.x; pl.z = this.base.z;
    pl.vx = pl.vz = 0;
    pl.crouch = true;
    this.game.audio.tone?.(180, 0.05, 0.04, 'triangle');
  }

  leave(restore = true) {
    const pl = this.game.player;
    this.dash = null; this.next = null;
    if (restore && this.active && this.base) { pl.x = this.base.x; pl.z = this.base.z; }
    this.active = null;
    this.blindT = 0;
    pl.crouch = false;
    this.game.weapons.coverSkip = null;
  }

  // Each frame on foot, before the normal movement. Returns true while in
  // cover (the player's movement is handled here).
  update(dt, aiming) {
    const g = this.game, pl = g.player, input = g.input;
    this.scanT -= dt;
    if (!this.active) {
      if (this.scanT <= 0) {
        this.scanT = 0.2;
        const armed = pl.weapon !== 'fists' || g.police.wanted > 0;
        this.offer = armed && pl.y < 0.05 ? this.find(pl.x, pl.z, g.cam.yaw + Math.PI) : null;
      }
      if (input.hit('KeyQ') && pl.y < 0.05 && !pl.shield) {
        const c = this.find(pl.x, pl.z, g.cam.yaw + Math.PI);
        if (c) { this.enter(c); return true; }
      }
      if (this.offer && !this.active && !g.hud.helpLocked) g.hud.help(`${this.keyLabel} : se mettre à couvert`);
      if (!this.active) return false;
    }
    const c = this.active;
    if (this.dash) return this.updateDash(dt);
    // Moved by something else (a door, a cutscene, a blast): no longer in cover.
    if (Math.hypot(pl.x - this.base.x, pl.z - this.base.z) > 1.6 || pl.y > 0.3) { this.leave(false); return false; }
    // The car drove off, burns, or we were pushed away: out of cover.
    if (c.kind === 'car' && (c.v.dead || c.v.speed > 2 || c.v.removed || !g.vehicles.includes(c.v))) { this.leave(); return false; }
    // The next cover where the camera looks: Space runs to it, low.
    this.nextT = (this.nextT || 0) - dt;
    if (this.nextT <= 0) { this.nextT = 0.2; this.next = this.nextCover(); }
    if (this.next && !g.hud.helpLocked) g.hud.help('Espace : courir au couvert suivant');
    if (input.hit('Space') && this.next) { this.startDash(this.next); return true; }
    if (input.hit('KeyQ') || input.hit('Space') || (input.sprint() && Math.hypot(input.axis().x, input.axis().y) > 0.1)) { this.leave(); return false; }
    const tx = -c.nz, tz = c.nx; // along the cover
    // Camera-relative stick, split along and away from the cover.
    const ax = input.axis();
    const camYaw = g.cam.yaw;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const mx = fx * ax.y + -fz * ax.x, mz = fz * ax.y + fx * ax.x;
    const along = mx * tx + mz * tz, away = mx * c.nx + mz * c.nz;
    if (away > 0.75 && Math.abs(along) < 0.45 && !aiming) { this.leave(); return false; }
    // Slide along (crouched walk), stopping at the edge.
    c.edge = 0;
    let speed = 0;
    if (Math.abs(along) > 0.2 && this.lean < 0.05) {
      const step = Math.sign(along) * Math.min(1, Math.abs(along)) * 1.9 * dt;
      const nx = this.base.x + tx * step, nz = this.base.z + tz * step;
      const hit = this.covered(c, nx, nz);
      if (hit) {
        if (c.kind === 'car') { c.nx = hit.nx; c.nz = hit.nz; this.base.x = hit.x + hit.nx * GAP; this.base.z = hit.z + hit.nz * GAP; } else { this.base.x = nx; this.base.z = nz; }
        speed = 1.9 * Math.min(1, Math.abs(along));
      } else c.edge = Math.sign(along);
    }
    // Where the cover ends on each side (for leaning out of tall cover).
    const endR = !this.covered(c, this.base.x + tx * 0.45, this.base.z + tz * 0.45);
    const endL = !this.covered(c, this.base.x - tx * 0.45, this.base.z - tz * 0.45);
    let side = endR && !endL ? 1 : endL && !endR ? -1 : 0;
    if (c.kind === 'car' && !side) {
      // A car's outline runs on round its corners, so its ends are found
      // from its size: near one, the gun (or the body) can go round it.
      const v = c.v, ca = Math.cos(v.heading), sa = Math.sin(v.heading);
      const ext = v.halfW * Math.abs(tx * ca - tz * sa) + v.halfL * Math.abs(tx * sa + tz * ca);
      const o = (this.base.x - v.x) * tx + (this.base.z - v.z) * tz;
      if (Math.abs(o) > ext - 0.6) side = Math.sign(o);
    }
    this.side = side;
    this.blindT = Math.max(0, this.blindT - dt);
    // Aiming: stand up over low cover, lean out past the edge of tall cover.
    // Firing without aiming is blind fire (the body stays down), except in
    // the middle of a tall wall where there is nowhere to put the gun.
    const up = aiming || (pl.shotT > 0 && !this.canBlind());
    this.stand = clamp(this.stand + (up ? 6 : -5) * dt, 0, 1);
    const wantLean = up && !c.low && side ? side : 0;
    this.lean += (wantLean - this.lean) * Math.min(1, dt * 9);
    pl.x = this.base.x + tx * this.lean * 0.75;
    pl.z = this.base.z + tz * this.lean * 0.75;
    pl.vx = tx * speed * Math.sign(along || 0); pl.vz = tz * speed * Math.sign(along || 0);
    pl.speed = speed;
    pl.crouch = !(up && (c.low || Math.abs(this.lean) > 0.5));
    // Facing: the cover (back to the open), or the crosshair when shooting.
    if (up) pl.heading = dampAngle(pl.heading, camYaw + Math.PI, 20, dt);
    else pl.heading = dampAngle(pl.heading, Math.atan2(-c.nx, -c.nz), 10, dt);
    // Standing over low cover: shots go over it, both ways.
    g.weapons.coverSkip = pl.crouch ? null : { v: c.v, x: this.base.x - c.nx * GAP, z: this.base.z - c.nz * GAP, r: 1.3 };
    return true;
  }

  // Cover to cover: the nearest cover 3 to 12 m out along the camera,
  // with a clear straight run to it.
  nextCover() {
    const g = this.game, grid = g.grid, b = this.base, yaw = g.cam.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const clear = (x0, z0, x1, z1) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 0.4);
      for (let i = 1; i < n; i++) { const t = grid.type(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n); if (t === T.BUILD || t === T.OBST || t === T.WATER) return false; }
      return true;
    };
    for (let s = 3; s <= 12; s += 1) {
      const x = b.x + fx * s, z = b.z + fz * s;
      const t = grid.type(x, z);
      if (t === T.BUILD || t === T.WATER) break;
      const c = this.find(x, z, Math.atan2(fx, fz), null);
      if (!c) continue;
      const tx = c.x + c.nx * GAP, tz = c.z + c.nz * GAP;
      if (Math.hypot(tx - b.x, tz - b.z) < 2.5) continue;
      if (c.kind === 'car' && this.active && c.v === this.active.v) continue;
      if (grid.type(tx, tz) === T.BUILD || !clear(b.x, b.z, tx, tz)) continue;
      return { c, x: tx, z: tz };
    }
    return null;
  }

  startDash(n) {
    const pl = this.game.player, b = this.base;
    this.dash = { x0: b.x, z0: b.z, x1: n.x, z1: n.z, c: n.c, t: 0, dur: Math.max(0.35, Math.hypot(n.x - b.x, n.z - b.z) / 5.6) };
    this.next = null; this.lean = 0; this.blindT = 0;
    pl.crouch = false;
    this.game.weapons.coverSkip = null;
  }

  updateDash(dt) {
    const g = this.game, pl = g.player, D = this.dash;
    D.t += dt;
    const k = Math.min(1, D.t / D.dur);
    pl.x = D.x0 + (D.x1 - D.x0) * k; pl.z = D.z0 + (D.z1 - D.z0) * k;
    pl.vx = (D.x1 - D.x0) / D.dur; pl.vz = (D.z1 - D.z0) / D.dur;
    pl.speed = 5.6; pl.crouch = false;
    pl.heading = dampAngle(pl.heading, Math.atan2(D.x1 - D.x0, D.z1 - D.z0), 14, dt);
    if (k >= 1) {
      this.dash = null;
      // (a car that has driven off in the meantime: just stand there)
      if (D.c.kind === 'car' && (D.c.v.dead || D.c.v.speed > 2 || D.c.v.removed)) { this.active = null; pl.crouch = false; return false; }
      this.enter(D.c);
    }
    return true;
  }

  // Blind fire is possible over low cover, or round the end of tall cover.
  canBlind() { const c = this.active; return !!c && (c.low || !!this.side); }

  // Where the gun pokes out for a blind shot, and the cover the shot must
  // ignore (it starts over or past it). Null: no blind fire from here.
  blindMuzzle() {
    const c = this.active;
    if (!c || !this.canBlind() || this.stand > 0.3) return null;
    const tx = -c.nz, tz = c.nx;
    const bx = this.base.x, bz = this.base.z;
    let x, y, z;
    if (c.low) {
      // Over the top, an arm's length up from the crouch.
      const top = c.kind === 'car' ? (c.v.def.hgt || 1.4) : 1.1;
      x = bx - c.nx * 0.45; z = bz - c.nz * 0.45; y = Math.max(1.2, top + 0.12);
    } else {
      // Round the end of the wall or van, at chest height.
      x = bx + tx * this.side * 0.7 - c.nx * 0.35; z = bz + tz * this.side * 0.7 - c.nz * 0.35; y = 1.15;
    }
    this.blindT = 0.45;
    return { x, y, z, nx: c.nx, nz: c.nz, skip: { v: c.v, x: bx - c.nx * GAP, z: bz - c.nz * GAP, r: 1.4 } };
  }

  // ---- Mission gunmen -----------------------------------------------------
  // Find a spot behind a car with the car between `p` and the threat.
  aiSpot(p, tx, tz) {
    const g = this.game;
    let best = null, bd = 12;
    for (const v of g.vehicles) {
      if (v.dead || v.def.bike || v.speed > 1 || v.boat) continue;
      const d0 = dist(v.x, v.z, p.x, p.z);
      if (d0 > 12) continue;
      // The far side of the car as seen from the threat; if a wall is
      // there (parked against a facade), the end of the car that still
      // hides from the threat.
      const ux = v.x - tx, uz = v.z - tz, ul = Math.hypot(ux, uz) || 1;
      const ax = Math.sin(v.heading), az = Math.cos(v.heading);
      const tries = [[ux / ul, uz / ul], [ax, az], [-ax, -az]];
      const dv = dist(v.x, v.z, tx, tz);
      for (const [dx, dz] of tries) {
        const q0 = carPoint(v, v.x + dx * 4, v.z + dz * 4);
        let ok = false;
        // (along the flank too: several can share one car, a step apart)
        for (const sl of [0, 1.3, -1.3]) {
          const q = sl ? carPoint(v, q0.x + q0.nx * 2 - q0.nz * sl, q0.z + q0.nz * 2 + q0.nx * sl) : q0;
          const sx = q.x + q.nx * GAP, sz = q.z + q.nz * GAP;
          if (g.grid.blocked(sx, sz) || dist(sx, sz, tx, tz) < dv + 0.3) continue;
          ok = true;
          if (g.peds.list.some((o) => o !== p && o.cover && !o.dead && dist(o.cover.x, o.cover.z, sx, sz) < 1)) continue;
          const d = dist(sx, sz, p.x, p.z);
          if (d < bd) { bd = d; best = { v, x: sx, z: sz, nx: q.nx, nz: q.nz }; }
          break;
        }
        if (ok) break;
      }
    }
    return best;
  }

  // Gunman behaviour in cover: run there, duck, pop up to shoot. Returns
  // 'move' | 'duck' | 'shoot' | null (no cover: the caller does its thing).
  aiUpdate(p, dt, tx, tz) {
    const g = this.game;
    p.coverT = (p.coverT ?? 0) - dt;
    if (p.cover && (p.cover.v.dead || p.cover.v.speed > 1.5 || !g.vehicles.includes(p.cover.v))) p.cover = null;
    if (!p.cover && p.coverT <= 0) {
      p.coverT = 3;
      const was = p.cover;
      p.cover = this.aiSpot(p, tx, tz);
      p.coverPhase = 0;
      if (!p.cover || !was || dist(was.x, was.z, p.cover.x, p.cover.z) > 0.5) { p.coverBest = 99; p.coverStall = 0; }
    }
    const c = p.cover;
    if (!c) { p.crouch = false; return null; }
    const d = dist(p.x, p.z, c.x, c.z);
    // (held off the spot by the car or by someone else: near enough will do)
    if (d < (p.coverBest ?? 99) - 0.05) { p.coverBest = d; p.coverStall = 0; } else p.coverStall = (p.coverStall || 0) + dt;
    if (d > 0.35 && !(d < 1.3 && p.coverStall > 0.5)) {
      p.crouch = false;
      p.speed = 4.6; p.anim = 'run';
      const want = Math.atan2(c.x - p.x, c.z - p.z);
      p.heading = dampAngle(p.heading, p.steerFree(want, true, 1.2), 10, dt);
      if (!p.move(dt, true) && d < 1.2) { p.x = c.x; p.z = c.z; }
      return 'move';
    }
    p.speed = 0;
    // Duck 1.2-2.4 s, then up for 1-1.6 s.
    p.coverPhase -= dt;
    if (p.coverPhase <= 0) { p.coverUp = !p.coverUp; p.coverPhase = p.coverUp ? 1 + (p.id % 5) * 0.15 : 1.2 + (p.id % 7) * 0.18; }
    // (bullets cracking past: back down at once, and stay there a while)
    if (p.suppT > 0.6 && p.coverUp) { p.coverUp = false; p.coverPhase = Math.max(p.coverPhase, p.suppT); }
    p.crouch = !p.coverUp;
    if (p.coverUp) { p.anim = 'aim'; p.heading = dampAngle(p.heading, Math.atan2(tx - p.x, tz - p.z), 12, dt); return 'shoot'; }
    p.anim = 'cover';
    p.heading = dampAngle(p.heading, Math.atan2(-c.nx, -c.nz), 8, dt);
    return 'duck';
  }
}
